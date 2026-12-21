import { prisma } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { TipoNotificacao } from "@prisma/client";
import { getOfficialTime } from "@/lib/time";
import { getLatestFirstNumber } from "@/lib/euromillions-api";
import { getFullUserFromRequest } from "@/lib/auth";
import { requirePermission } from "@/lib/rbac/checkPermission";
import { requireAldeiaAccess } from "@/lib/auth/requireAldeiaAccess";
import { formatEUR } from '@/lib/money';
import { releaseParticipationCommission } from '@/lib/commission-lifecycle';

function parseOfficialDrawDate(value: string): Date | null {
  const raw = value.trim();
  if (!raw) return null;

  // ISO (YYYY-MM-DD or full ISO timestamp).
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
    }
    return null;
  }

  // Portuguese/European date (DD/MM/YYYY or DD-MM-YYYY).
  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(raw);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) return null;
  return parsed;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const { id } = await params;
    const grelha = await prisma.grelhaEuromilhoes.findUnique({
      where: { id },
      include: { jogo: { include: { evento: { select: { aldeiaId: true } } } } },
    });
    if (!grelha) {
      return NextResponse.json({ error: "Grelha não encontrada" }, { status: 404 });
    }
    const aldeiaId = grelha.jogo.evento?.aldeiaId;
    if (!aldeiaId) {
      return NextResponse.json({ error: "Jogo sem aldeia proprietária válida" }, { status: 409 });
    }
    const tenantDenied = await requireAldeiaAccess(user.id, aldeiaId);
    if (tenantDenied) return tenantDenied;
    // SUPER_ADMIN tem bypass global explícito; os restantes exigem MANAGE_ALDEIA nesta aldeia.
    if (user.role !== "super_admin") {
      const permissionDenied = await requirePermission(user.id, "MANAGE_ALDEIA", aldeiaId);
      if (permissionDenied) return permissionDenied;
    }

    if (grelha.estado !== "preenchida") {
      return NextResponse.json(
        { error: "Só é possível sortear grelhas com estado 'preenchida'" },
        { status: 409 }
      );
    }

    const numerosOcupados: number[] = JSON.parse(grelha.numerosOcupados || "[]");
    if (numerosOcupados.length === 0) {
      return NextResponse.json({ error: "Grelha sem números vendidos" }, { status: 400 });
    }

    // Não aceitar resultados sem data ou de uma extracção diferente da
    // calendarizada. Um resultado antigo da API nunca pode fechar esta grelha.
    if (!grelha.sorteioData) {
      return NextResponse.json({ error: "Data do sorteio oficial não configurada na grelha." }, { status: 409 });
    }

    const apiResult = await getLatestFirstNumber();
    if (
      apiResult.numero === null ||
      !Number.isInteger(apiResult.numero) ||
      apiResult.numero < 1 ||
      apiResult.numero > 50 ||
      !apiResult.data
    ) {
      return NextResponse.json(
        { error: "Não existe um resultado oficial válido e datado. O sorteio foi bloqueado; não é permitido escolher manualmente o número." },
        { status: 503 }
      );
    }

    const officialDate = parseOfficialDrawDate(apiResult.data);
    if (!officialDate) {
      return NextResponse.json({ error: "A API devolveu uma data oficial inválida." }, { status: 503 });
    }

    const scheduledDateKey = grelha.sorteioData.toISOString().slice(0, 10);
    const officialDateKey = officialDate.toISOString().slice(0, 10);
    if (officialDateKey !== scheduledDateKey) {
      return NextResponse.json(
        { error: "O resultado mais recente da API não corresponde à data desta grelha. O sorteio permanece por concluir." },
        { status: 409 }
      );
    }

    const horaOficial = await getOfficialTime();
    if (horaOficial < grelha.sorteioData) {
      return NextResponse.json(
        { error: `O sorteio oficial ainda não ocorreu. Sorteio marcado para ${grelha.sorteioData.toISOString()}.` },
        { status: 400 }
      );
    }

    const numeroSorteado = apiResult.numero;
    const isVendido = numerosOcupados.includes(numeroSorteado);
    let vencedorId: string | null = null;
    let participacaoVencedoraId: string | null = null;
    let premioCents = 0;
    let jogoNome = "Euromilhões";

    await prisma.$transaction(async (tx) => {
      // Claim condicional: só uma execução concorrente pode fechar a grelha.
      const claimed = await tx.grelhaEuromilhoes.updateMany({
        where: { id, estado: "preenchida" },
        data: {
          estado: "sorteada",
          numeroSorteado,
          dataSorteio: new Date(),
          dataResultadoOficial: officialDate,
          vencedorId: null,
          fonteResultado: "api",
        },
      });
      if (claimed.count !== 1) throw new Error("GRELHA_JA_SORTEADA");

      if (isVendido) {
        const participacoes = await tx.participacao.findMany({
          where: { grelhaId: id, estadoPagamento: "concluido" },
          orderBy: { createdAt: "asc" },
        });

        const participacao = participacoes.find((p) => {
          try {
            const dados: Record<string, unknown> | null = typeof p.dadosParticipacao === "string"
              ? JSON.parse(p.dadosParticipacao) as Record<string, unknown>
              : p.dadosParticipacao && typeof p.dadosParticipacao === "object"
                ? p.dadosParticipacao as Record<string, unknown>
                : null;
            if (typeof dados?.numero === "number" && Number.isInteger(dados.numero)) {
              return dados.numero === numeroSorteado;
            }

            const rawNumeros = dados?.numeros ?? dados?.numerosSelecionados ?? p.numerosSelecionados;
            let numeros: unknown = rawNumeros;
            if (typeof rawNumeros === "string") {
              try {
                numeros = JSON.parse(rawNumeros) as unknown;
              } catch {
                numeros = rawNumeros.split(",").map((value) => Number(value.trim()));
              }
            }
            return Array.isArray(numeros) &&
              numeros.some((value: unknown) => typeof value === "number" && Number.isInteger(value) && value === numeroSorteado);
          } catch {
            return false;
          }
        });

        if (!participacao || !participacao.userId) {
          throw new Error("NUMERO_MARCADO_VENDIDO_SEM_PARTICIPACAO_PAGA");
        }

        const winnerClaim = await tx.participacao.updateMany({
          where: {
            id: participacao.id,
            grelhaId: id,
            estadoPagamento: "concluido",
            ganhador: false,
            premioEntregue: false,
          },
          data: { ganhador: true },
        });
        if (winnerClaim.count !== 1) throw new Error("PARTICIPACAO_VENCEDORA_JA_ALTERADA");

        vencedorId = participacao.userId;
        participacaoVencedoraId = participacao.id;
        premioCents = grelha.premioValorCents ?? 0;
        if (!Number.isSafeInteger(premioCents) || premioCents < 0) {
          throw new Error("VALOR_PREMIO_INVALIDO");
        }

        const jogo = await tx.jogo.findUnique({
          where: { id: grelha.jogoId },
          select: { nome: true, evento: { select: { aldeiaId: true } } },
        });
        jogoNome = jogo?.nome ?? "Euromilhões";

        if (premioCents > 0) {
          const credited = await tx.user.updateMany({
            where: { id: vencedorId, deletedAt: null },
            data: { saldoCents: { increment: premioCents } },
          });
          if (credited.count !== 1) throw new Error("UTILIZADOR_VENCEDOR_INDISPONIVEL");

          await tx.transacao.create({
            data: {
              valorCents: premioCents,
              tipo: "premio_dinheiro",
              descricao: `Prémio Euromilhões - Grelha #${grelha.numero}`,
              referencia: `SORTEIO-${id}`,
              estado: "concluido",
              userId: vencedorId,
            },
          });

          await tx.notificacao.create({
            data: {
              tipo: TipoNotificacao.premio,
              titulo: "Parabéns! Ganhaste o Euromilhões!",
              mensagem: `Ganhaste ${formatEUR(premioCents)} no ${jogoNome} com o número oficial ${numeroSorteado}. O prémio foi creditado na tua carteira.`,
              userId: vencedorId,
            },
          });

          // O crédito automático é a entrega do prémio: marcar na mesma transacção
          // para que saldo, ledger, notificação e estado da participação façam commit/rollback juntos.
          const deliveryClaim = await tx.participacao.updateMany({
            where: {
              id: participacao.id,
              grelhaId: id,
              ganhador: true,
              premioEntregue: false,
            },
            data: { premioEntregue: true },
          });
          if (deliveryClaim.count !== 1) throw new Error("PARTICIPACAO_PREMIO_JA_ENTREGUE");
        }
      }

      await tx.grelhaEuromilhoes.update({
        where: { id },
        data: { vencedorId },
      });

      const participacoesComissao = await tx.participacao.findMany({
        where: { grelhaId: id, estadoPagamento: 'concluido' },
        select: { id: true },
      });
      for (const participacao of participacoesComissao) {
        await releaseParticipationCommission(tx, participacao.id, user.id);
      }

      const jogoAudit = await tx.jogo.findUnique({
        where: { id: grelha.jogoId },
        select: { evento: { select: { aldeiaId: true } } },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: jogoAudit?.evento.aldeiaId ?? null,
          action: "sorteio.euromilhoes",
          resource: "grelha_euromilhoes",
          resourceId: id,
          ip: request.headers.get("x-forwarded-for") ?? undefined,
          userAgent: request.headers.get("user-agent") ?? undefined,
          metadata: {
            jogoNome,
            numeroSorteado,
            fonte: "api",
            dataResultadoOficial: officialDate.toISOString(),
            vencedorId,
            participacaoVencedoraId,
            premioCents,
          },
        },
      });
    });

    const updated = await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id } });
    return NextResponse.json({
      success: true,
      data: updated,
      sorteio: {
        numeroSorteado,
        isVendido,
        vencedorId,
        participacaoVencedoraId,
        fonte: "api",
        dataResultadoOficial: officialDate.toISOString(),
        premioCreditado: premioCents,
      },
    });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    if (
      ["GRELHA_JA_SORTEADA", "PARTICIPACAO_VENCEDORA_JA_ALTERADA"].includes(error.message)
    ) {
      return NextResponse.json({ error: "Esta grelha já foi sorteada ou está a ser processada." }, { status: 409 });
    }
    if (
      ["NUMERO_MARCADO_VENDIDO_SEM_PARTICIPACAO_PAGA", "VALOR_PREMIO_INVALIDO", "UTILIZADOR_VENCEDOR_INDISPONIVEL", "PARTICIPACAO_PREMIO_JA_ENTREGUE"].includes(error.message)
    ) {
      return NextResponse.json({ error: "Inconsistência financeira na grelha. O sorteio foi revertido e exige reconciliação." }, { status: 409 });
    }
    console.error("Error drawing Euromilhões grid:", error);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
