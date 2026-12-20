// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { EstadoPatrocinio, PosicaoPatrocinio } from "@prisma/client";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";
import {
  assertSponsorshipPositionAvailable,
  setPilotVillageEnabled,
  SponsorshipPositionConflictError,
} from "@/lib/sponsorship/constraints";
import { isCategoriaPermitida } from "@/lib/sponsorship/categories";
import { GET as publicSponsors } from "@/app/api/jogos/[id]/patrocinio/route";

const PREFIX = `test-f7-sponsorship-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let prisma: Awaited<ReturnType<typeof getPostgresPrisma>>;
let sequence = 0;
let actorId = "";

async function seedAldeia(enabled = false) {
  sequence += 1;
  const slug = `${PREFIX}-aldeia-${sequence}`;
  return prisma.aldeia.create({
    data: {
      nome: slug,
      slug,
      tipoOrganizacao: "aldeia",
      patrocinioEnabled: enabled,
    },
  });
}

async function seedGame(aldeiaId: string) {
  sequence += 1;
  const slug = `${PREFIX}-evento-${sequence}`;
  const evento = await prisma.evento.create({
    data: {
      nome: slug,
      slug,
      dataInicio: new Date(Date.now() - 60_000),
      dataFim: new Date(Date.now() + 86_400_000),
      aldeiaId,
    },
  });
  return prisma.jogo.create({
    data: {
      nome: `${slug}-rifa`,
      tipo: "rifa",
      configuracao: "{}",
      precoCents: 500,
      stockInicial: 10,
      stockAtual: 10,
      eventoId: evento.id,
      aldeiaId,
    },
  });
}

async function seedSponsor(jogoId: string, aldeiaId: string, posicao: PosicaoPatrocinio) {
  sequence += 1;
  return prisma.patrocinadorJogo.create({
    data: {
      jogoId,
      aldeiaId,
      nome: `${PREFIX}-sponsor-${sequence}`,
      categoria: "RESTAURACAO",
      posicao,
      estado: EstadoPatrocinio.ATIVO,
      valorPagoCents: 5000,
      feePercentagemAplicada: 15,
      feeMinimoAplicadoCents: 1000,
      feeCents: 1000,
      dataInicio: new Date(Date.now() - 60_000),
      dataFim: new Date(Date.now() + 86_400_000),
    },
  });
}

describe("F7 sponsorship — PostgreSQL 16 real database", () => {
  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    const actor = await prisma.user.create({
      data: {
        nome: `${PREFIX}-actor`,
        email: `${PREFIX}-actor@example.test`,
        password: "integration-test-hash",
        role: "super_admin",
      },
    });
    actorId = actor.id;
  });

  afterAll(async () => {
    const aldeias = await prisma.aldeia.findMany({
      where: { slug: { startsWith: PREFIX } },
      select: { id: true },
    });
    const aldeiaIds = aldeias.map((item) => item.id);
    if (aldeiaIds.length) {
      await prisma.auditLog.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      await prisma.patrocinadorJogo.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      await prisma.jogo.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      await prisma.evento.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      await prisma.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
    }
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.deleteMany({ where: { id: actorId } });
    }
    await cleanupTestData(PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("flag por aldeia nasce false e o GET público não expõe patrocinadores quando desligada", async () => {
    const aldeia = await seedAldeia();
    const jogo = await seedGame(aldeia.id);
    expect(aldeia.patrocinioEnabled).toBe(false);
    await seedSponsor(jogo.id, aldeia.id, PosicaoPatrocinio.TOPO);
    const response = await publicSponsors(
      new NextRequest(`http://localhost/api/jogos/${jogo.id}/patrocinio`),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });

  it("regra de aldeia piloto: A activa, B rejeitada, A desactiva e B activa", async () => {
    const a = await seedAldeia();
    const b = await seedAldeia();
    const enableA = await prisma.$transaction(
      (tx) => setPilotVillageEnabled(tx, a.id, true, actorId),
      { isolationLevel: "Serializable" },
    );
    expect(enableA).toMatchObject({ kind: "updated", aldeia: { patrocinioEnabled: true } });

    const enableBWhileAActive = await prisma.$transaction(
      (tx) => setPilotVillageEnabled(tx, b.id, true, actorId),
      { isolationLevel: "Serializable" },
    );
    expect(enableBWhileAActive).toEqual({ kind: "pilot_conflict" });
    expect(await prisma.aldeia.count({ where: { patrocinioEnabled: true, id: { in: [a.id, b.id] } } })).toBe(1);

    const disableA = await prisma.$transaction(
      (tx) => setPilotVillageEnabled(tx, a.id, false, actorId),
      { isolationLevel: "Serializable" },
    );
    expect(disableA).toMatchObject({ kind: "updated", aldeia: { patrocinioEnabled: false } });
    const enableBAfterDisable = await prisma.$transaction(
      (tx) => setPilotVillageEnabled(tx, b.id, true, actorId),
      { isolationLevel: "Serializable" },
    );
    expect(enableBAfterDisable).toMatchObject({ kind: "updated", aldeia: { patrocinioEnabled: true } });
  });

  it.each([
    PosicaoPatrocinio.TOPO,
    PosicaoPatrocinio.LATERAL,
    PosicaoPatrocinio.RODAPE,
    PosicaoPatrocinio.ALL,
  ])("persiste posição oficial %s e snapshots de fee", async (posicao) => {
    const aldeia = await seedAldeia(true);
    const jogo = await seedGame(aldeia.id);
    const created = await prisma.$transaction(async (tx) => {
      await assertSponsorshipPositionAvailable(tx, jogo.id, posicao);
      return tx.patrocinadorJogo.create({
        data: {
          jogoId: jogo.id,
          aldeiaId: aldeia.id,
          nome: `${PREFIX}-${posicao}-${sequence}`,
          categoria: "RESTAURACAO",
          posicao,
          estado: EstadoPatrocinio.ATIVO,
          valorPagoCents: 5000,
          feePercentagemAplicada: 15,
          feeMinimoAplicadoCents: 1000,
          feeCents: 1000,
          dataInicio: new Date(Date.now() - 60_000),
          dataFim: new Date(Date.now() + 86_400_000),
        },
      });
    }, { isolationLevel: "Serializable" });
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: created.id } });
    expect(persisted.posicao).toBe(posicao);
    expect(persisted.feePercentagemAplicada).toBe(15);
    expect(persisted.feeMinimoAplicadoCents).toBe(1000);
  });

  it("categorias permitidas são aceites e proibidas rejeitadas pela política existente", () => {
    expect(isCategoriaPermitida("RESTAURACAO")).toBe(true);
    expect(isCategoriaPermitida("OUTRO_PERMITIDO")).toBe(true);
    expect(isCategoriaPermitida("TABACO")).toBe(false);
    expect(isCategoriaPermitida("BEBIDAS_ALCOOLICAS")).toBe(false);
  });

  it("ALL em jogo vazio é aceite e bloqueia TOPO e segundo ALL", async () => {
    const aldeia = await seedAldeia(true);
    const jogo = await seedGame(aldeia.id);
    await seedSponsor(jogo.id, aldeia.id, PosicaoPatrocinio.ALL);
    await expect(prisma.$transaction(
      (tx) => assertSponsorshipPositionAvailable(tx, jogo.id, PosicaoPatrocinio.TOPO),
      { isolationLevel: "Serializable" },
    )).rejects.toBeInstanceOf(SponsorshipPositionConflictError);
    await expect(prisma.$transaction(
      (tx) => assertSponsorshipPositionAvailable(tx, jogo.id, PosicaoPatrocinio.ALL),
      { isolationLevel: "Serializable" },
    )).rejects.toBeInstanceOf(SponsorshipPositionConflictError);
  });

  it("TOPO existente bloqueia ALL e combinações individuais bloqueiam ALL", async () => {
    const aldeiaA = await seedAldeia(true);
    const jogoA = await seedGame(aldeiaA.id);
    await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
    await expect(prisma.$transaction(
      (tx) => assertSponsorshipPositionAvailable(tx, jogoA.id, PosicaoPatrocinio.ALL),
      { isolationLevel: "Serializable" },
    )).rejects.toBeInstanceOf(SponsorshipPositionConflictError);

    const aldeiaB = await seedAldeia(true);
    const jogoB = await seedGame(aldeiaB.id);
    await seedSponsor(jogoB.id, aldeiaB.id, PosicaoPatrocinio.TOPO);
    await seedSponsor(jogoB.id, aldeiaB.id, PosicaoPatrocinio.RODAPE);
    await expect(prisma.$transaction(
      (tx) => assertSponsorshipPositionAvailable(tx, jogoB.id, PosicaoPatrocinio.ALL),
      { isolationLevel: "Serializable" },
    )).rejects.toBeInstanceOf(SponsorshipPositionConflictError);
  });

  it("a listagem pública apresenta apenas ALL, sem duplicar posições", async () => {
    const aldeia = await seedAldeia(true);
    const jogo = await seedGame(aldeia.id);
    await seedSponsor(jogo.id, aldeia.id, PosicaoPatrocinio.ALL);
    // Seed a legacy conflicting row directly to verify the public GET remains defensive.
    await seedSponsor(jogo.id, aldeia.id, PosicaoPatrocinio.TOPO);
    const response = await publicSponsors(
      new NextRequest(`http://localhost/api/jogos/${jogo.id}/patrocinio`),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(response.status).toBe(200);
    const rows = await response.json();
    expect(rows.map((row: { posicao: string }) => row.posicao).sort()).toEqual(["ALL"]);
  });

  it("alteração de logótipo e remoção persistem o registo de cleanup", async () => {
    const aldeia = await seedAldeia(true);
    const jogo = await seedGame(aldeia.id);
    const sponsor = await seedSponsor(jogo.id, aldeia.id, PosicaoPatrocinio.RODAPE);
    await prisma.$transaction(async (tx) => {
      await tx.patrocinadorJogo.update({
        where: { id: sponsor.id },
        data: { logoBlobKey: "sponsors/test/old.png", logoUrl: "https://blob.test/old.png" },
      });
      await tx.patrocinadorLogoCleanup.create({
        data: {
          patrocinadorId: sponsor.id,
          blobKey: "sponsors/test/old.png",
          deleteAfter: new Date(Date.now() + 30 * 86_400_000),
        },
      });
      await tx.patrocinadorJogo.update({
        where: { id: sponsor.id },
        data: { estado: EstadoPatrocinio.REMOVIDO },
      });
    });
    const [persisted, cleanups] = await Promise.all([
      prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } }),
      prisma.patrocinadorLogoCleanup.findMany({ where: { patrocinadorId: sponsor.id } }),
    ]);
    expect(persisted.estado).toBe(EstadoPatrocinio.REMOVIDO);
    expect(cleanups.map((item) => item.blobKey).sort()).toEqual(["sponsors/test/old.png"]);
  });
});
