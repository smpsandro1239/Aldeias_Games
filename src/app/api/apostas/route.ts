import { NextRequest, NextResponse } from "next/server";
import { Prisma } from '@prisma/client';
import { prisma } from "@/lib/db";
import { getFullUserFromRequest } from "@/lib/auth";
import { resolvePermissions } from '@/lib/rbac/resolvePermissions';
import { executeWithRetry } from '@/lib/transaction-retry';
import { escapeHtml } from "@/lib/utils";
import { getPrecoEfetivo } from '@/lib/game-pricing';
import { fromCents, hasExactCents, mulCents, toCents } from '@/lib/money';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const tipo = searchParams.get("tipo");
    const jogoId = searchParams.get("jogoId");
    const user = await getFullUserFromRequest(request);

    const canViewPlayerData = Boolean(user);
    const filters: Prisma.ApostaWhereInput[] = [];

    if (tipo) filters.push({ jogo: { tipo: tipo as any } });
    if (jogoId) filters.push({ jogoId });

    if (user) {
      switch (user.role) {
        case "super_admin":
          break;
        case "aldeia_admin":
          if (!user.aldeiaId) {
            return NextResponse.json({ error: "Aldeia não associada" }, { status: 403 });
          }
          filters.push({ jogo: { evento: { aldeiaId: user.aldeiaId } } });
          break;
        case "vendedor":
        case "user":
          filters.push({ vendedorId: user.id });
          break;
        default:
          return NextResponse.json({ error: "Não autorizado" }, { status: 403 });
      }
    }

    const apostas = await prisma.aposta.findMany({
      where: filters.length > 0 ? { AND: filters } : {},
      select: {
        id: true,
        numeros: true,
        pago: true,
        jogoId: true,
        createdAt: true,
        ...(canViewPlayerData
          ? {
              jogadorNome: true,
              jogadorTelefone: true,
              jogadorEmail: true,
              vendedorId: true,
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    const data = apostas.map((aposta) => {
      let numeros: number[] = [];
      try {
        const parsed = typeof aposta.numeros === "string"
          ? JSON.parse(aposta.numeros || "[]")
          : aposta.numeros;
        if (Array.isArray(parsed)) {
          numeros = parsed.filter((numero): numero is number =>
            typeof numero === "number" && Number.isInteger(numero)
          );
        }
      } catch {
        // registo legado malformado
      }

      return {
        id: aposta.id,
        numeros,
        pago: aposta.pago,
        jogoId: aposta.jogoId,
        createdAt: aposta.createdAt,
        ...(canViewPlayerData
          ? {
              jogadorNome: aposta.jogadorNome,
              jogadorTelefone: aposta.jogadorTelefone,
              jogadorEmail: aposta.jogadorEmail,
              vendedorId: aposta.vendedorId,
            }
          : {}),
      };
    });

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Erro ao buscar apostas:", error);
    return NextResponse.json(
      { error: "Erro ao buscar apostas" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { jogoId, numeros, jogador, pago, usarSaldo } = body;

    if (
      typeof jogoId !== "string" ||
      !Array.isArray(numeros) ||
      numeros.length === 0 ||
      !numeros.every((numero: unknown) => typeof numero === "number" && Number.isInteger(numero) && numero > 0) ||
      new Set(numeros).size !== numeros.length ||
      !jogador ||
      typeof jogador.nome !== "string" ||
      !jogador.nome.trim()
    ) {
      return NextResponse.json(
        { error: "Dados inválidos. É necessário jogoId, números e nome do jogador." },
        { status: 400 }
      );
    }

    const jogo = await prisma.jogo.findUnique({
      where: { id: jogoId },
    });

    if (!jogo) {
      return NextResponse.json(
        { error: "Jogo não encontrado" },
        { status: 404 }
      );
    }

    const jogadorNome = escapeHtml(jogador.nome.trim().slice(0, 100));
    const jogadorTelefone = typeof jogador.telefone === "string"
      ? jogador.telefone.replace(/[^+0-9]/g, "").slice(0, 20)
      : null;
    const jogadorEmail = typeof jogador.email === "string"
      ? jogador.email.trim().toLowerCase().slice(0, 254)
      : null;

    if (jogadorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(jogadorEmail)) {
      return NextResponse.json({ error: "Email do jogador inválido" }, { status: 400 });
    }
    if (jogador.telefone && (!jogadorTelefone || jogadorTelefone.replace(/\D/g, "").length < 9)) {
      return NextResponse.json({ error: "Telefone do jogador inválido" }, { status: 400 });
    }

    const user = await getFullUserFromRequest(request) as any;

    if (!user) {
      return NextResponse.json(
        { error: "Deve estar autenticado para registar apostas" },
        { status: 401 }
      );
    }

    const precoJogo = getPrecoEfetivo(jogo);
    if (!Number.isFinite(precoJogo) || precoJogo <= 0 || !hasExactCents(precoJogo)) {
      return NextResponse.json(
        { error: "Preço do jogo inválido ou não configurado" },
        { status: 400 }
      );
    }
    // Custo em cêntimos (evita drift 0.1+0.2); saldo DB ainda em euros float legado.
    const custoTotalCents = mulCents(toCents(precoJogo), numeros.length);
    const custoTotal = fromCents(custoTotalCents);

    const permResult = user ? await resolvePermissions(user.id, user.aldeiaId ?? undefined) : null;
    const canExecuteVenda = permResult?.hasPermission('EXECUTE_VENDA' as any) ?? false;

    const isSaldoPayment = Boolean(usarSaldo);
    const isCashSale = Boolean(pago) && !isSaldoPayment;

    if (isCashSale && !canExecuteVenda) {
      return NextResponse.json(
        { error: "Pagamento em dinheiro apenas disponível para vendedores autenticados." },
        { status: 403 }
      );
    }

    if (isSaldoPayment) {
      if (!Number.isSafeInteger(user.saldoCents) || user.saldoCents < 0) {
        return NextResponse.json({ error: "Saldo inválido; requer reconciliação" }, { status: 409 });
      }
      if (user.saldoCents < custoTotalCents) {
        return NextResponse.json(
          { error: "Saldo insuficiente" },
          { status: 400 }
        );
      }
    }

    const result = await executeWithRetry(() => prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const apostasExistentes = await tx.aposta.findMany({
        where: { jogoId },
      });

      const numerosOcupados = new Set(
        apostasExistentes.flatMap((a: (typeof apostasExistentes)[number]) => {
          try {
            return typeof a.numeros === 'string' ? JSON.parse(a.numeros || "[]") : a.numeros;
          } catch {
            return [];
          }
        })
      );

      const numerosIndisponiveis = numeros.filter((n: number) =>
        numerosOcupados.has(n)
      );

      if (numerosIndisponiveis.length > 0) {
        throw new Error(`Números ocupados: ${numerosIndisponiveis.join(", ")}`);
      }

      if (isSaldoPayment && user) {
        const debited = await tx.user.updateMany({
          where: { id: user.id, saldoCents: { gte: custoTotalCents } },
          data: { saldoCents: { decrement: custoTotalCents } },
        });
        if (debited.count === 0) throw new Error('SALDO_INSUFICIENTE');

        await tx.transacao.create({
          data: {
            userId: user.id,
            valorCents: -custoTotalCents,
            tipo: "pagamento_jogo",
            descricao: `Poio da Vaca - ${numeros.length} números (${jogo.nome})`,
            referencia: jogoId,
          },
        });
      }

      const vendedorAssociado = canExecuteVenda ? user.id : (user?.id || null);

      const aposta = await tx.aposta.create({
        data: {
          jogoId,
          numeros: JSON.stringify(numeros),
          jogadorNome,
          jogadorTelefone,
          jogadorEmail,
          vendedorId: vendedorAssociado,
          pago: isSaldoPayment || (isCashSale && canExecuteVenda),
        },
      });

      // Aposta física vendida por vendedor: reconhece a comissão na venda,
      // mas mantém-na pendente até ao resultado final do jogo.
      if (isCashSale && canExecuteVenda && user?.role === 'vendedor' && user.comissaoAtiva) {
        const vendedor = await tx.user.findUnique({
          where: { id: user.id },
          select: { id: true, role: true, aldeiaId: true, comissaoAtiva: true, comissaoPercentual: true },
        });
        if (!vendedor || vendedor.role !== 'vendedor' || !vendedor.comissaoAtiva || !vendedor.aldeiaId) {
          throw new Error('APOSTA_COMMISSION_SELLER_INVALID');
        }
        const config = await tx.comissaoCents.findUnique({ where: { vendedorId: vendedor.id }, select: { percentual: true, aldeiaId: true } });
        if (config?.aldeiaId && config.aldeiaId !== vendedor.aldeiaId) throw new Error('APOSTA_COMMISSION_TENANT_MISMATCH');
        const percentual = config?.percentual ?? vendedor.comissaoPercentual ?? 5;
        if (!Number.isFinite(percentual) || percentual < 0 || percentual > 50) throw new Error('APOSTA_COMMISSION_PERCENTAGE_INVALID');
        const valorComissaoCents = mulCents(custoTotalCents, percentual / 100);
        if (!Number.isSafeInteger(valorComissaoCents) || valorComissaoCents < 0) throw new Error('APOSTA_COMMISSION_AMOUNT_INVALID');
        if (valorComissaoCents > 0) {
          const referencia = `COMISSAO:APOSTA:${aposta.id}`;
          const existing = await tx.transacao.findFirst({ where: { tipo: 'comissao', referencia } });
          if (existing) throw new Error('APOSTA_COMMISSION_REFERENCE_CONFLICT');
          const movimento = await tx.transacao.create({ data: {
            userId: vendedor.id, valorCents: valorComissaoCents, tipo: 'comissao',
            descricao: `Comissão POS — aposta ${aposta.id}`, referencia, estado: 'pendente',
            dadosAdicionais: { origem: 'pos_aposta', apostaId: aposta.id, jogoId, aldeiaId: vendedor.aldeiaId, baseComissaoCents: custoTotalCents, percentual },
          } });
          await tx.user.update({ where: { id: vendedor.id }, data: { comissaoTotalCents: { increment: valorComissaoCents } } });
          await tx.auditLog.create({ data: {
            userId: vendedor.id, aldeiaId: vendedor.aldeiaId, action: 'POS_VENDOR_COMMISSION_ACCRUED',
            resource: 'aposta', resourceId: aposta.id,
            metadata: { commissionTransactionId: movimento.id, jogoId, baseComissaoCents: custoTotalCents, percentual, valorComissaoCents },
          } });
        }
      }

      if (isSaldoPayment && user) {
        const cashbackPercent = 0.05;
        const cashbackCents = mulCents(custoTotalCents, cashbackPercent);

        await tx.user.update({
          where: { id: user.id },
          data: { saldoCents: { increment: cashbackCents } },
        });

        await tx.transacao.create({
          data: {
            userId: user.id,
            valorCents: cashbackCents,
            tipo: "cashback",
            descricao: `Cashback Poio da Vaca: ${jogo.nome}`,
            referencia: jogoId,
          },
        });
      }

      return aposta;
    }));

    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error("Erro ao criar aposta:", error);
    return NextResponse.json(
      { error: error.message || "Erro ao criar aposta" },
      { status: error.message?.includes("ocupados") ? 409 : (error.message === 'SALDO_INSUFICIENTE' ? 400 : 500) }
    );
  }
}
