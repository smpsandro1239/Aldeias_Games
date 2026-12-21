import { NextRequest, NextResponse } from "next/server";
import { CategoriaPatrocinador, EstadoPatrocinio, PosicaoPatrocinio } from "@prisma/client";
import { z } from "zod";
import { del } from "@vercel/blob";
import { prisma } from "@/lib/db";
import { authorizeSponsorJogo, auditRequestMetadata } from "@/lib/sponsorship/route-auth";
import { calculateFeeCents } from "@/lib/sponsorship/calculate-fee";
import { isCategoriaPermitida } from "@/lib/sponsorship/categories";
import { SponsorLogoValidationError, uploadSponsorLogo } from "@/lib/sponsorship/blob";
import { assertSponsorshipPositionAvailable } from "@/lib/sponsorship/constraints";

type Context = { params: Promise<{ id: string }> };
const positionValues = ["TOPO", "RODAPE", "LATERAL", "ALL"] as const;
const categoryValues = [
  "RESTAURACAO", "CAFE_BAR", "MERCEARIA", "PADARIA", "FARMACIA", "SERVICOS_LOCAIS",
  "BANCO", "SEGUROS", "TELECOMUNICACOES", "AUTOMOVEL", "MODA", "TECNOLOGIA",
  "EDUCACAO", "SAUDE", "DESPORTO", "OUTRO_PERMITIDO", "TABACO", "BEBIDAS_ALCOOLICAS",
  "MEDICAMENTOS_SUJEITOS_RECEITA", "JOGOS_AZAR", "PARTIDOS_POLITICOS", "CRIPTOMOEDAS",
  "CONTEUDO_ADULTO", "ARMAS", "OUTRO_PROIBIDO",
] as const;

const createSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  categoria: z.enum(categoryValues),
  url: z.string().trim().url().max(500).optional().or(z.literal("")),
  valorPagoCents: z.coerce.number().int().safe().min(500),
  posicao: z.enum(positionValues),
  dataInicio: z.coerce.date(),
  dataFim: z.coerce.date(),
  descricao: z.string().trim().max(1000).optional().or(z.literal("")),
}).refine((value) => value.dataInicio < value.dataFim, {
  message: "dataInicio tem de ser anterior a dataFim",
  path: ["dataFim"],
});

const patchSchema = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  categoria: z.enum(categoryValues).optional(),
  url: z.string().trim().url().max(500).optional().or(z.literal("")),
  valorPagoCents: z.coerce.number().int().safe().min(500).optional(),
  posicao: z.enum(positionValues).optional(),
  dataInicio: z.coerce.date().optional(),
  dataFim: z.coerce.date().optional(),
  descricao: z.string().trim().max(1000).optional().or(z.literal("")),
});

async function readForm(form: FormData) {
  const value = (key: string) => {
    const item = form.get(key);
    return typeof item === "string" ? item : undefined;
  };
  return {
    values: {
      nome: value("nome"),
      categoria: value("categoria"),
      url: value("url"),
      valorPagoCents: value("valorPagoCents"),
      posicao: value("posicao"),
      dataInicio: value("dataInicio"),
      dataFim: value("dataFim"),
      descricao: value("descricao"),
    },
    logo: form.get("logo"),
  };
}

async function audit(
  request: NextRequest,
  userId: string,
  aldeiaId: string,
  action: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await prisma.auditLog.create({
    data: {
      userId,
      aldeiaId,
      action,
      resource: "PatrocinadorJogo",
      resourceId,
      metadata: { ...metadata, ...auditRequestMetadata(request) },
    },
  });
}

export async function POST(request: NextRequest, context: Context) {
  let uploadedBlobKey: string | null = null;
  try {
    const { id: jogoId } = await context.params;
    const auth = await authorizeSponsorJogo(request, jogoId);
    if (auth.response) return auth.response;
    const { user, jogo } = auth;

    if (!jogo.evento.aldeia.patrocinioEnabled) {
      return NextResponse.json({ error: "Patrocínios desativados nesta aldeia" }, { status: 403 });
    }

    const form = await request.formData();
    const { values, logo } = await readForm(form);
    const parsed = createSchema.safeParse(values);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
    }
    const data = parsed.data;

    if (!isCategoriaPermitida(data.categoria)) {
      await audit(request, user.id, jogo.evento.aldeiaId, "PATROCINIO_CATEGORIA_PROIBIDA", jogoId, {
        categoria: data.categoria,
        tentativa: "create",
      });
      return NextResponse.json({ error: "Categoria de patrocinador não permitida" }, { status: 400 });
    }

    if (!(logo instanceof File)) {
      return NextResponse.json({ error: "O logótipo é obrigatório" }, { status: 400 });
    }

    const config = await prisma.configuracaoPlataforma.findUnique({ where: { id: "global" } });
    const feePercentagem = config?.feePercentagem ?? 15;
    const feeMinimoCents = config?.feeMinimoCents ?? 1000;
    const feeCents = calculateFeeCents({
      valorPagoCents: data.valorPagoCents,
      feePercentagem,
      feeMinimoCents,
    });

    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "BLOB_READ_WRITE_TOKEN não está configurado" }, { status: 503 });
    }

    const uploaded = await uploadSponsorLogo(
      Buffer.from(await logo.arrayBuffer()),
      logo.name,
      jogoId,
    );
    uploadedBlobKey = uploaded.blobKey;

    const sponsor = await prisma.$transaction(async (tx) => {
      await assertSponsorshipPositionAvailable(tx, jogoId, data.posicao);
      const created = await tx.patrocinadorJogo.create({
        data: {
          jogoId,
          aldeiaId: jogo.evento.aldeiaId,
          nome: data.nome,
          categoria: data.categoria as CategoriaPatrocinador,
          descricao: data.descricao || null,
          websiteUrl: data.url || null,
          logoUrl: uploaded.url,
          logoBlobKey: uploaded.blobKey,
          posicao: data.posicao as PosicaoPatrocinio,
          estado: EstadoPatrocinio.ATIVO,
          valorPagoCents: data.valorPagoCents,
          feePercentagemAplicada: feePercentagem,
          feeMinimoAplicadoCents: feeMinimoCents,
          feeCents,
          dataInicio: data.dataInicio,
          dataFim: data.dataFim,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: jogo.evento.aldeiaId,
          action: "PATROCINIO_CRIADO",
          resource: "PatrocinadorJogo",
          resourceId: created.id,
          metadata: {
            jogoId,
            nome: created.nome,
            posicao: created.posicao,
            valorPagoCents: created.valorPagoCents,
            feeCents: created.feeCents,
            ...auditRequestMetadata(request),
          },
        },
      });
      return created;
    }, { isolationLevel: "Serializable" });

    uploadedBlobKey = null;
    return NextResponse.json({ data: sponsor }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "SPONSORSHIP_POSITION_CONFLICT") {
      if (uploadedBlobKey) { try { await del(uploadedBlobKey); } catch {} }
      return NextResponse.json({ error: "A posição ALL é exclusiva ou a posição já está ocupada" }, { status: 409 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      if (uploadedBlobKey) { try { await del(uploadedBlobKey); } catch {} }
      return NextResponse.json({ error: "Conflito concorrente na posição de patrocínio" }, { status: 409 });
    }
    if (error instanceof SponsorLogoValidationError) {
      if (uploadedBlobKey) {
        try { await del(uploadedBlobKey); } catch (cleanupError) {
          console.error("[F7] Falha ao limpar Blob após validação:", cleanupError);
        }
      }
      return NextResponse.json(
        { error: error.message, code: error.reason },
        { status: error.reason === "too_large" ? 413 : 400 },
      );
    }
    if (uploadedBlobKey) {
      try { await del(uploadedBlobKey); } catch (cleanupError) {
        console.error("[F7] Falha ao limpar Blob após rollback:", cleanupError);
      }
    }
    console.error("[F7] POST patrocinio:", error);
    return NextResponse.json({ error: "Erro ao criar patrocínio" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, context: Context) {
  let uploadedBlobKey: string | null = null;
  try {
    const { id: jogoId } = await context.params;
    const auth = await authorizeSponsorJogo(request, jogoId);
    if (auth.response) return auth.response;
    const { user, jogo } = auth;

    const form = await request.formData();
    const { values, logo } = await readForm(form);
    const raw: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined && value !== "") raw[key] = value;
    }
    const hasLogo = logo instanceof File && logo.size > 0;
    if (Object.keys(raw).length === 0 && !hasLogo) {
      return NextResponse.json(
        { error: "Indica pelo menos um campo (metadados ou logótipo)." },
        { status: 400 },
      );
    }
    const parsed = patchSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
    }
    const data = parsed.data;
    const sponsorId = form.get("patrocinadorId");
    if (typeof sponsorId !== "string" || !sponsorId) {
      return NextResponse.json({ error: "patrocinadorId é obrigatório" }, { status: 400 });
    }

    const current = await prisma.patrocinadorJogo.findFirst({
      where: { id: sponsorId, jogoId, aldeiaId: jogo.evento.aldeiaId },
    });
    if (!current) return NextResponse.json({ error: "Patrocinador não encontrado" }, { status: 404 });

    if (data.categoria !== undefined && !isCategoriaPermitida(data.categoria)) {
      await audit(request, user.id, jogo.evento.aldeiaId, "PATROCINIO_CATEGORIA_PROIBIDA", sponsorId, {
        categoria: data.categoria,
        tentativa: "update",
      });
      return NextResponse.json({ error: "Categoria de patrocinador não permitida" }, { status: 400 });
    }

    const dataInicio = data.dataInicio ?? current.dataInicio;
    const dataFim = data.dataFim ?? current.dataFim;
    if (dataInicio >= dataFim) {
      return NextResponse.json({ error: "dataInicio tem de ser anterior a dataFim" }, { status: 400 });
    }

    const posicao = data.posicao ?? current.posicao;

    let newLogo: { url: string; blobKey: string } | null = null;
    if (logo instanceof File && logo.size > 0) {
      if (!process.env.BLOB_READ_WRITE_TOKEN) {
        return NextResponse.json({ error: "BLOB_READ_WRITE_TOKEN não está configurado" }, { status: 503 });
      }
      newLogo = await uploadSponsorLogo(Buffer.from(await logo.arrayBuffer()), logo.name, jogoId);
      uploadedBlobKey = newLogo.blobKey;
    } else if (logo !== null && !(logo instanceof File)) {
      return NextResponse.json({ error: "Ficheiro de logótipo inválido" }, { status: 400 });
    }

    const nextValor = data.valorPagoCents ?? current.valorPagoCents;
    const nextFee = data.valorPagoCents === undefined
      ? current.feeCents
      : calculateFeeCents({
          valorPagoCents: nextValor,
          feePercentagem: current.feePercentagemAplicada,
          feeMinimoCents: current.feeMinimoAplicadoCents,
        });

    const updated = await prisma.$transaction(async (tx) => {
      await assertSponsorshipPositionAvailable(tx, jogoId, posicao, sponsorId);
      const result = await tx.patrocinadorJogo.update({
        where: { id: sponsorId },
        data: {
          ...("nome" in data ? { nome: data.nome } : {}),
          ...("categoria" in data ? { categoria: data.categoria as CategoriaPatrocinador } : {}),
          ...("url" in data ? { websiteUrl: data.url || null } : {}),
          ...("descricao" in data ? { descricao: data.descricao || null } : {}),
          ...(data.posicao ? { posicao: data.posicao as PosicaoPatrocinio } : {}),
          ...(data.dataInicio ? { dataInicio: data.dataInicio } : {}),
          ...(data.dataFim ? { dataFim: data.dataFim } : {}),
          ...(data.valorPagoCents !== undefined ? { valorPagoCents: nextValor, feeCents: nextFee } : {}),
          ...(newLogo ? { logoUrl: newLogo.url, logoBlobKey: newLogo.blobKey } : {}),
        },
      });
      if (newLogo && current.logoBlobKey) {
        await tx.patrocinadorLogoCleanup.create({
          data: {
            patrocinadorId: sponsorId,
            blobKey: current.logoBlobKey,
            deleteAfter: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: jogo.evento.aldeiaId,
          action: "PATROCINIO_EDITADO",
          resource: "PatrocinadorJogo",
          resourceId: sponsorId,
          metadata: {
            jogoId,
            campos: Object.keys(data),
            logotipoAlterado: Boolean(newLogo),
            valorPagoCents: result.valorPagoCents,
            feeCents: result.feeCents,
            ...auditRequestMetadata(request),
          },
        },
      });
      return result;
    }, { isolationLevel: "Serializable" });

    uploadedBlobKey = null;
    return NextResponse.json({ data: updated });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "SPONSORSHIP_POSITION_CONFLICT") {
      if (uploadedBlobKey) { try { await del(uploadedBlobKey); } catch {} }
      return NextResponse.json({ error: "A posição ALL é exclusiva ou a posição já está ocupada" }, { status: 409 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      if (uploadedBlobKey) { try { await del(uploadedBlobKey); } catch {} }
      return NextResponse.json({ error: "Conflito concorrente na posição de patrocínio" }, { status: 409 });
    }
    if (error instanceof SponsorLogoValidationError) {
      if (uploadedBlobKey) {
        try { await del(uploadedBlobKey); } catch (cleanupError) {
          console.error("[F7] Falha ao limpar Blob após validação:", cleanupError);
        }
      }
      return NextResponse.json(
        { error: error.message, code: error.reason },
        { status: error.reason === "too_large" ? 413 : 400 },
      );
    }
    if (uploadedBlobKey) {
      try { await del(uploadedBlobKey); } catch (cleanupError) {
        console.error("[F7] Falha ao limpar Blob após rollback:", cleanupError);
      }
    }
    console.error("[F7] PATCH patrocinio:", error);
    return NextResponse.json({ error: "Erro ao editar patrocínio" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const { id: jogoId } = await context.params;
    const auth = await authorizeSponsorJogo(request, jogoId);
    if (auth.response) return auth.response;
    const { user, jogo } = auth;
    const body = await request.json().catch(() => ({}));
    const sponsorId = typeof body.patrocinadorId === "string" ? body.patrocinadorId : "";
    if (!sponsorId) return NextResponse.json({ error: "patrocinadorId é obrigatório" }, { status: 400 });

    const current = await prisma.patrocinadorJogo.findFirst({
      where: { id: sponsorId, jogoId, aldeiaId: jogo.evento.aldeiaId },
    });
    if (!current) return NextResponse.json({ error: "Patrocinador não encontrado" }, { status: 404 });
    if (current.estado === EstadoPatrocinio.REMOVIDO) {
      return NextResponse.json({ error: "Patrocínio já removido" }, { status: 409 });
    }

    const removed = await prisma.$transaction(async (tx) => {
      const result = await tx.patrocinadorJogo.update({
        where: { id: sponsorId },
        data: { estado: EstadoPatrocinio.REMOVIDO },
      });
      if (current.logoBlobKey) {
        await tx.patrocinadorLogoCleanup.create({
          data: {
            patrocinadorId: sponsorId,
            blobKey: current.logoBlobKey,
            deleteAfter: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: jogo.evento.aldeiaId,
          action: "PATROCINIO_REMOVIDO",
          resource: "PatrocinadorJogo",
          resourceId: sponsorId,
          metadata: {
            jogoId,
            logoCleanupAgendado: Boolean(current.logoBlobKey),
            ...auditRequestMetadata(request),
          },
        },
      });
      return result;
    });
    return NextResponse.json({ data: removed });
  } catch (error) {
    console.error("[F7] DELETE patrocinio:", error);
    return NextResponse.json({ error: "Erro ao remover patrocínio" }, { status: 500 });
  }
}

export async function GET(_request: NextRequest, context: Context) {
  try {
    const { id: jogoId } = await context.params;
    const jogo = await prisma.jogo.findUnique({
      where: { id: jogoId },
      select: {
        id: true,
        evento: { select: { aldeia: { select: { patrocinioEnabled: true } } } },
      },
    });
    if (!jogo) return NextResponse.json({ error: "Jogo não encontrado" }, { status: 404 });
    if (!jogo.evento.aldeia.patrocinioEnabled) return NextResponse.json(null);

    const now = new Date();
    const sponsors = await prisma.patrocinadorJogo.findMany({
      where: {
        jogoId,
        estado: EstadoPatrocinio.ATIVO,
        dataInicio: { lte: now },
        dataFim: { gte: now },
      },
      orderBy: [{ posicao: "asc" }, { createdAt: "asc" }],
      select: {
        nome: true,
        logoUrl: true,
        websiteUrl: true,
        posicao: true,
      },
    });
    if (sponsors.length === 0) return NextResponse.json(null);
    // Defensive rendering: legacy/conflicting rows must never make ALL appear
    // alongside individual positions in the public game surface.
    const visibleSponsors = sponsors.some((sponsor) => sponsor.posicao === "ALL")
      ? sponsors.filter((sponsor) => sponsor.posicao === "ALL")
      : sponsors;
    return NextResponse.json(visibleSponsors.map((sponsor) => ({
      nome: sponsor.nome,
      logoUrl: sponsor.logoUrl,
      url: sponsor.websiteUrl,
      posicao: sponsor.posicao,
    })));
  } catch (error) {
    console.error("[F7] GET patrocinio público:", error);
    return NextResponse.json({ error: "Erro ao obter patrocínios" }, { status: 500 });
  }
}
