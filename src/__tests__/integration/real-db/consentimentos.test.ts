// @vitest-environment node
/**
 * Real DB: consentimentos RGPD.
 * Verifica GET vazio/isolado por utilizador, POST create/update/retirada com
 * upsert pelo composto (userId, tipo), versão do texto, AuditLog consent_changed,
 * validação de tipo e compatibilidade do endpoint legacy /api/rgpd/consentimento.
 */
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

const PASSWORD = "PasswordAtual!123";

describe("Real DB: consentimentos RGPD", () => {
  let prisma: any;
  let auth: any;
  let consentGET: any;
  let consentPOST: any;
  let legacyPOST: any;
  let user: any;
  let accessToken: string;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    auth = await import("@/lib/auth");
    const route = await import("@/app/api/consentimentos/route");
    consentGET = route.GET;
    consentPOST = route.POST;
    legacyPOST = (await import("@/app/api/rgpd/consentimento/route")).POST;
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  function makeRequest(
    path: string,
    method: "GET" | "POST",
    bearer?: string,
    body?: unknown
  ) {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": "vitest",
    };
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    return new NextRequest(`http://localhost:3000${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function waitForAudit(userId: string, action: string, count = 1) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const audits = await prisma.auditLog.findMany({
        where: { userId, action },
        orderBy: { createdAt: "asc" },
      });
      if (audits.length >= count) return audits;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return prisma.auditLog.findMany({
      where: { userId, action },
      orderBy: { createdAt: "asc" },
    });
  }

  async function createUser(email: string, nome: string) {
    const created = await prisma.user.create({
      data: {
        nome,
        email,
        password: await auth.hashPassword(PASSWORD),
        role: "user",
        emailVerificado: true,
        onboardingCompleted: true,
      },
    });
    const token = await auth.generateToken({
      userId: created.id,
      email: created.email,
      role: created.role,
    });
    return { user: created, token };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.consentimento.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.rateLimit.deleteMany({});
    await prisma.user.deleteMany({});
    const created = await createUser("consentimentos@teste.pt", "Ana Consentimentos");
    user = created.user;
    accessToken = created.token;
  });

  it("GET sem registos devolve array vazio; sem auth → 401", async () => {
    const empty = await consentGET(
      makeRequest("/api/consentimentos", "GET", accessToken)
    );
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);

    const unauth = await consentGET(makeRequest("/api/consentimentos", "GET"));
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toEqual({ error: "Não autorizado" });
  });

  it("POST cria, atualiza e retira consentimento sem duplicar linhas e audita cada alteração", async () => {
    const before = Date.now();
    const createdRes = await consentPOST(
      makeRequest("/api/consentimentos", "POST", accessToken, {
        tipo: "marketing",
        concedido: true,
        versaoTexto: "v1",
      })
    );
    expect(createdRes.status).toBe(200);
    const created = await createdRes.json();
    expect(created).toMatchObject({
      tipo: "marketing",
      concedido: true,
      versaoTexto: "v1",
    });
    expect(new Date(created.data).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(created.id).toBeUndefined();
    expect(created.userId).toBeUndefined();

    let rows = await prisma.consentimento.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: user.id,
      tipo: "marketing",
      concedeu: true,
      versaoTexto: "v1",
      userAgent: "vitest",
    });

    const updateRes = await consentPOST(
      makeRequest("/api/consentimentos", "POST", accessToken, {
        tipo: "marketing",
        concedido: true,
        versaoTexto: "v2",
      })
    );
    expect(updateRes.status).toBe(200);
    expect(await updateRes.json()).toMatchObject({
      tipo: "marketing",
      concedido: true,
      versaoTexto: "v2",
    });

    const withdrawRes = await consentPOST(
      makeRequest("/api/consentimentos", "POST", accessToken, {
        tipo: "marketing",
        concedido: false,
        versaoTexto: "v2",
      })
    );
    expect(withdrawRes.status).toBe(200);
    expect(await withdrawRes.json()).toMatchObject({
      tipo: "marketing",
      concedido: false,
      versaoTexto: "v2",
    });

    rows = await prisma.consentimento.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].concedeu).toBe(false);
    expect(rows[0].versaoTexto).toBe("v2");

    const audits = await waitForAudit(user.id, "consent_changed", 3);
    expect(audits).toHaveLength(3);
    const metadata = audits.map((a: any) =>
      typeof a.metadata === "string" ? JSON.parse(a.metadata) : a.metadata
    );
    expect(metadata[0]).toEqual({
      tipo: "marketing",
      concedido: true,
      versaoTexto: "v1",
    });
    expect(metadata[2]).toEqual({
      tipo: "marketing",
      concedido: false,
      versaoTexto: "v2",
    });

    const listRes = await consentGET(
      makeRequest("/api/consentimentos", "GET", accessToken)
    );
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual([
      {
        tipo: "marketing",
        concedido: false,
        versaoTexto: "v2",
        data: expect.any(String),
      },
    ]);
  });

  it("tipos distintos coexistem e ficam isolados por utilizador", async () => {
    for (const tipo of ["marketing", "comunicacoes", "cookies_analiticos"]) {
      const res = await consentPOST(
        makeRequest("/api/consentimentos", "POST", accessToken, {
          tipo,
          concedido: tipo === "comunicacoes",
          versaoTexto: "v1",
        })
      );
      expect(res.status).toBe(200);
    }

    const other = await createUser("outro.consentimento@teste.pt", "Outro");
    const otherRes = await consentPOST(
      makeRequest("/api/consentimentos", "POST", other.token, {
        tipo: "marketing",
        concedido: true,
        versaoTexto: "v1",
      })
    );
    expect(otherRes.status).toBe(200);

    const listRes = await consentGET(
      makeRequest("/api/consentimentos", "GET", accessToken)
    );
    const list = await listRes.json();
    expect(list).toHaveLength(3);
    expect(list.map((c: any) => c.tipo)).toEqual([
      "comunicacoes",
      "cookies_analiticos",
      "marketing",
    ]);
    expect(await prisma.consentimento.count({ where: { userId: user.id } })).toBe(3);
    expect(await prisma.consentimento.count({ where: { userId: other.user.id } })).toBe(1);
  });

  it("tipo inválido → 400 sem criar registo nem auditoria; sem auth → 401", async () => {
    const invalid = await consentPOST(
      makeRequest("/api/consentimentos", "POST", accessToken, {
        tipo: "publicidade",
        concedido: true,
        versaoTexto: "v1",
      })
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: "Tipo de consentimento inválido" });
    expect(await prisma.consentimento.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "consent_changed" } })).toBe(0);

    const unauth = await consentPOST(
      makeRequest("/api/consentimentos", "POST", undefined, {
        tipo: "marketing",
        concedido: true,
        versaoTexto: "v1",
      })
    );
    expect(unauth.status).toBe(401);
    expect(await prisma.consentimento.count()).toBe(0);
  });

  it("endpoint legacy /api/rgpd/consentimento faz upsert para utilizador autenticado", async () => {
    const first = await legacyPOST(
      makeRequest("/api/rgpd/consentimento", "POST", accessToken, {
        tipo: "cookies",
        concedeu: true,
      })
    );
    expect(first.status).toBe(200);

    const second = await legacyPOST(
      makeRequest("/api/rgpd/consentimento", "POST", accessToken, {
        tipo: "cookies",
        concedeu: false,
      })
    );
    expect(second.status).toBe(200);

    const rows = await prisma.consentimento.findMany({
      where: { userId: user.id, tipo: "cookies" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].concedeu).toBe(false);
  });
});
