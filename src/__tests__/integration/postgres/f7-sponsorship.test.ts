// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { EstadoPatrocinio, PermissionKey, PosicaoPatrocinio, RoleName } from "@prisma/client";
import { AUTH_COOKIE_NAME, generateToken } from "@/lib/auth";
import { POST as toggleSponsorship } from "@/app/api/superadmin/aldeias/[id]/toggle-patrocinio/route";

// The route remains real; only the external Blob boundary is replaced in this PostgreSQL suite.
vi.mock("@/lib/sponsorship/blob", () => ({
  uploadSponsorLogo: vi.fn(async () => ({
    url: "https://blob.test/f7-http-logo.png",
    blobKey: "sponsors/test/f7-http-logo.png",
  })),
}));
vi.mock("@vercel/blob", () => ({ del: vi.fn(async () => undefined) }));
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
  const httpActorIds: string[] = [];
  let superAdminToken = "";
  let regularUserToken = "";

  async function seedHttpActor(
    role: "super_admin" | "aldeia_admin" | "user",
    aldeiaId?: string,
  ) {
    sequence += 1;
    const email = `${PREFIX}-http-${role}-${sequence}@example.test`;
    const user = await prisma.user.create({
      data: {
        nome: `${PREFIX}-http-${role}`,
        email,
        password: "integration-test-hash",
        role,
        aldeiaId: aldeiaId ?? null,
      },
    });
    httpActorIds.push(user.id);

    const mfaVerified = role === "super_admin" || role === "aldeia_admin";
    if (mfaVerified) {
      await prisma.twoFactorAuth.create({
        data: { userId: user.id, secret: "f7-postgres-test-secret", enabled: true },
      });
    }

    if (role === "super_admin") {
      const globalRole = await prisma.role.upsert({
        where: { name: RoleName.SUPER_ADMIN },
        create: { name: RoleName.SUPER_ADMIN, description: "Super administrator test role" },
        update: {},
      });
      await prisma.userGlobalRole.create({
        data: { userId: user.id, roleId: globalRole.id },
      });
    }

    if (role === "aldeia_admin") {
      const permission = await prisma.permission.findUniqueOrThrow({
        where: { key: PermissionKey.MANAGE_ALDEIA },
      });
      await prisma.userPermission.create({
        data: { userId: user.id, permissionId: permission.id, aldeiaId: aldeiaId! , allow: true },
      });
    }

    const token = await generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      aldeiaId: user.aldeiaId,
      mfaVerified,
    });
    return { user, token };
  }

  function httpRequest(
    method: string,
    url: string,
    token?: string,
    body?: FormData | string,
  ): NextRequest {
    const headers = new Headers();
    if (token) headers.set("cookie", `${AUTH_COOKIE_NAME}=${token}`);
    if (typeof body === "string") headers.set("content-type", "application/json");
    return new NextRequest(url, { method, headers, body });
  }

  function sponsorForm(
    values: Partial<Record<"nome" | "categoria" | "valorPagoCents" | "posicao" | "dataInicio" | "dataFim" | "patrocinadorId", string>> = {},
    withLogo = false,
  ) {
    const form = new FormData();
    form.set("nome", values.nome ?? "Patrocinador HTTP");
    form.set("categoria", values.categoria ?? "RESTAURACAO");
    form.set("valorPagoCents", values.valorPagoCents ?? "5000");
    form.set("posicao", values.posicao ?? "TOPO");
    form.set("dataInicio", values.dataInicio ?? new Date(Date.now() - 60_000).toISOString());
    form.set("dataFim", values.dataFim ?? new Date(Date.now() + 86_400_000).toISOString());
    if (values.patrocinadorId) form.set("patrocinadorId", values.patrocinadorId);
    if (withLogo) {
      form.set("logo", new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }));
    }
    return form;
  }

  async function seedHttpCrudFixture() {
    const aldeiaA = await seedAldeia(true);
    const aldeiaB = await seedAldeia(false);
    const jogoA = await seedGame(aldeiaA.id);
    const adminA = await seedHttpActor("aldeia_admin", aldeiaA.id);
    const adminB = await seedHttpActor("aldeia_admin", aldeiaB.id);
    return { aldeiaA, aldeiaB, jogoA, adminA, adminB };
  }

  describe("F7 HTTP authenticated handlers — PostgreSQL 16", () => {
    beforeAll(async () => {
      process.env.JWT_SECRET ||= "F7-http-integration-secret-2026-12-20-strong-entropy";
      // O adapter Blob é substituído acima; o handler exige a presença do token antes de o invocar.
      process.env.BLOB_READ_WRITE_TOKEN ||= "f7-postgres-test-blob-token";
      const superAdmin = await seedHttpActor("super_admin");
      superAdminToken = superAdmin.token;
      const regular = await seedHttpActor("user");
      regularUserToken = regular.token;
    });

    it("POST patrocinador sem sessão devolve 401", async () => {
      const { jogoA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, undefined, sponsorForm()),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(401);
    });

    it("POST patrocinador com regular user devolve 403", async () => {
      const { jogoA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, regularUserToken, sponsorForm()),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(403);
    });

    it("POST admin da aldeia A cria patrocinador em jogo de A e persiste snapshots", async () => {
      const { aldeiaA, jogoA, adminA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({}, true)),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(201);
      const payload = await response.json();
      const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: payload.data.id } });
      expect(persisted).toMatchObject({
        jogoId: jogoA.id,
        aldeiaId: aldeiaA.id,
        posicao: PosicaoPatrocinio.TOPO,
        feePercentagemAplicada: 15,
        feeMinimoAplicadoCents: 1000,
      });
      expect(persisted.logoUrl).toBe("https://blob.test/f7-http-logo.png");
    });

    it("POST admin da aldeia B em jogo da aldeia A devolve 403", async () => {
      const { jogoA, adminB } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminB.token, sponsorForm()),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(403);
    });

    it("POST TOPO quando já existe ALL devolve 409", async () => {
      const { jogoA, adminA } = await seedHttpCrudFixture();
      await seedSponsor(jogoA.id, (await prisma.jogo.findUniqueOrThrow({ where: { id: jogoA.id } })).aldeiaId, PosicaoPatrocinio.ALL);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({}, true)),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(409);
    });

    it("POST ALL quando já existe TOPO devolve 409", async () => {
      const { jogoA, aldeiaA, adminA } = await seedHttpCrudFixture();
      await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ posicao: "ALL" }, true)),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(409);
    });

    it("POST categoria proibida devolve 400 com o código de validação real", async () => {
      const { jogoA, adminA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ categoria: "TABACO" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("Categoria de patrocinador não permitida");
    });

    it("POST posição inválida devolve 400", async () => {
      const { jogoA, adminA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).POST(
        httpRequest("POST", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ posicao: "HEADER" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(400);
    });

    it("PATCH patrocinador sem sessão devolve 401", async () => {
      const { jogoA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).PATCH(
        httpRequest("PATCH", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, undefined, sponsorForm({ patrocinadorId: "missing", posicao: "LATERAL" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(401);
    });

    it("PATCH admin da aldeia B não edita patrocinador de A", async () => {
      const { aldeiaA, jogoA, adminB } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).PATCH(
        httpRequest("PATCH", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminB.token, sponsorForm({ patrocinadorId: sponsor.id, posicao: "LATERAL" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(403);
    });

    it("PATCH altera TOPO para LATERAL e persiste a posição", async () => {
      const { aldeiaA, jogoA, adminA } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).PATCH(
        httpRequest("PATCH", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ patrocinadorId: sponsor.id, posicao: "LATERAL" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(200);
      const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
      expect(persisted.posicao).toBe(PosicaoPatrocinio.LATERAL);
    });

    it("PATCH TOPO para ALL com posições individuais adicionais devolve 409", async () => {
      const { aldeiaA, jogoA, adminA } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.RODAPE);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).PATCH(
        httpRequest("PATCH", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ patrocinadorId: sponsor.id, posicao: "ALL" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(409);
    });

    it("PATCH mantendo a própria posição não gera auto-conflito", async () => {
      const { aldeiaA, jogoA, adminA } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).PATCH(
        httpRequest("PATCH", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, sponsorForm({ patrocinadorId: sponsor.id, posicao: "TOPO" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(200);
      expect((await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } })).posicao).toBe(PosicaoPatrocinio.TOPO);
    });

    it("DELETE patrocinador sem sessão devolve 401", async () => {
      const { jogoA } = await seedHttpCrudFixture();
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).DELETE(
        httpRequest("DELETE", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, undefined, JSON.stringify({ patrocinadorId: "missing" })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(401);
    });

    it("DELETE admin da aldeia B não remove patrocinador de A", async () => {
      const { aldeiaA, jogoA, adminB } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).DELETE(
        httpRequest("DELETE", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminB.token, JSON.stringify({ patrocinadorId: sponsor.id })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(403);
      expect((await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } })).estado).toBe(EstadoPatrocinio.ATIVO);
    });

    it("DELETE remove logicamente e regista cleanup do logótipo", async () => {
      const { aldeiaA, jogoA, adminA } = await seedHttpCrudFixture();
      const sponsor = await seedSponsor(jogoA.id, aldeiaA.id, PosicaoPatrocinio.TOPO);
      await prisma.patrocinadorJogo.update({
        where: { id: sponsor.id },
        data: { logoBlobKey: "sponsors/test/delete-logo.png", logoUrl: "https://blob.test/delete-logo.png" },
      });
      const response = await (await import("@/app/api/jogos/[id]/patrocinio/route")).DELETE(
        httpRequest("DELETE", `http://localhost/api/jogos/${jogoA.id}/patrocinio`, adminA.token, JSON.stringify({ patrocinadorId: sponsor.id })),
        { params: Promise.resolve({ id: jogoA.id }) },
      );
      expect(response.status).toBe(200);
      const [persisted, cleanups] = await Promise.all([
        prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } }),
        prisma.patrocinadorLogoCleanup.findMany({ where: { patrocinadorId: sponsor.id } }),
      ]);
      expect(persisted.estado).toBe(EstadoPatrocinio.REMOVIDO);
      expect(cleanups.map((item) => item.blobKey).sort()).toEqual(["sponsors/test/delete-logo.png"]);
    });

    it("toggle patrocinio nega regular user com 403", async () => {
      const aldeia = await seedAldeia();
      const response = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeia.id}/toggle-patrocinio`, regularUserToken, JSON.stringify({ enabled: true })),
        { params: Promise.resolve({ id: aldeia.id }) },
      );
      expect(response.status).toBe(403);
    });

    it("toggle patrocinio nega admin de aldeia com 403", async () => {
      const aldeia = await seedAldeia();
      const admin = await seedHttpActor("aldeia_admin", aldeia.id);
      const response = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeia.id}/toggle-patrocinio`, admin.token, JSON.stringify({ enabled: true })),
        { params: Promise.resolve({ id: aldeia.id }) },
      );
      expect(response.status).toBe(403);
    });

    it("super_admin activa A, recebe 409 ao activar B, desactiva A e activa B", async () => {
      // O teste directo do helper anterior deixa uma aldeia piloto activa;
      // limpar apenas fixtures deste PREFIX antes de provar o fluxo HTTP isolado.
      await prisma.aldeia.updateMany({
        where: { slug: { startsWith: PREFIX }, patrocinioEnabled: true },
        data: { patrocinioEnabled: false },
      });
      const aldeiaA = await seedAldeia();
      const aldeiaB = await seedAldeia();
      const activateA = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeiaA.id}/toggle-patrocinio`, superAdminToken, JSON.stringify({ enabled: true })),
        { params: Promise.resolve({ id: aldeiaA.id }) },
      );
      expect(activateA.status).toBe(200);
      expect((await prisma.aldeia.findUniqueOrThrow({ where: { id: aldeiaA.id } })).patrocinioEnabled).toBe(true);

      const activateBWhileAActive = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeiaB.id}/toggle-patrocinio`, superAdminToken, JSON.stringify({ enabled: true })),
        { params: Promise.resolve({ id: aldeiaB.id }) },
      );
      expect(activateBWhileAActive.status).toBe(409);

      const disableA = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeiaA.id}/toggle-patrocinio`, superAdminToken, JSON.stringify({ enabled: false })),
        { params: Promise.resolve({ id: aldeiaA.id }) },
      );
      expect(disableA.status).toBe(200);

      const activateBAfterDisable = await toggleSponsorship(
        httpRequest("POST", `http://localhost/api/superadmin/aldeias/${aldeiaB.id}/toggle-patrocinio`, superAdminToken, JSON.stringify({ enabled: true })),
        { params: Promise.resolve({ id: aldeiaB.id }) },
      );
      expect(activateBAfterDisable.status).toBe(200);
      expect((await prisma.aldeia.findUniqueOrThrow({ where: { id: aldeiaB.id } })).patrocinioEnabled).toBe(true);
    });
  });

});
