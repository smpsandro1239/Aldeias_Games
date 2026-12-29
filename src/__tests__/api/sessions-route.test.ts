// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  prisma: {
    refreshToken: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  getFullUserFromRequest: vi.fn(),
  logAudit: vi.fn(),
  getCurrentRefreshTokenId: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: h.getFullUserFromRequest,
  getCurrentRefreshTokenId: h.getCurrentRefreshTokenId,
}));
vi.mock("@/lib/audit", () => ({ logAudit: h.logAudit }));

import { GET as getSessions } from "@/app/api/auth/sessions/route";
import { DELETE as deleteAllSessions } from "@/app/api/auth/sessions/route";
import { DELETE as deleteOneSession } from "@/app/api/auth/sessions/[id]/route";

const SESSIONS = [
  {
    id: "rt-1",
    device: "Chrome em Windows",
    ip: "127.0.0.1",
    createdAt: new Date("2026-12-28T10:00:00.000Z"),
    expiresAt: new Date("2027-01-05T10:00:00.000Z"),
    lastUsedAt: new Date("2026-12-28T11:00:00.000Z"),
  },
  {
    id: "rt-2",
    device: "Safari em iOS",
    ip: "10.0.0.5",
    createdAt: new Date("2026-12-28T09:00:00.000Z"),
    expiresAt: new Date("2027-01-05T09:00:00.000Z"),
    lastUsedAt: null,
  },
];

function makeGetRequest() {
  return new NextRequest("http://localhost:3000/api/auth/sessions", {
    method: "GET",
    headers: { "user-agent": "vitest" },
  });
}

function makeDeleteRequest(sessionId?: string) {
  return new NextRequest(`http://localhost:3000/api/auth/sessions/${sessionId ?? "rt-2"}`, {
    method: "DELETE",
    headers: { "user-agent": "vitest" },
  });
}

function makeDeleteAllRequest() {
  return new NextRequest("http://localhost:3000/api/auth/sessions", {
    method: "DELETE",
    headers: { "user-agent": "vitest" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.getFullUserFromRequest.mockResolvedValue({
    id: "user-1",
    nome: "Ana Teste",
    email: "ana@teste.pt",
    role: "user",
  });
  h.getCurrentRefreshTokenId.mockResolvedValue("rt-1");
  h.prisma.refreshToken.updateMany.mockResolvedValue({ count: 0 });
  h.prisma.refreshToken.update.mockResolvedValue({ id: "rt-2" });
  h.prisma.refreshToken.findUnique.mockResolvedValue({ userId: "user-1" });
});

describe("GET /api/auth/sessions", () => {
  it("sem autenticação → 401", async () => {
    h.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await getSessions(makeGetRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(h.prisma.refreshToken.findMany).not.toHaveBeenCalled();
  });

  it("devolve lista de sessões sem expor o token, com current=true na sessão atual", async () => {
    h.prisma.refreshToken.findMany.mockResolvedValueOnce(SESSIONS);

    const res = await getSessions(makeGetRequest());

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toHaveLength(2);
    expect(data[0]).toEqual({
      id: "rt-1",
      device: "Chrome em Windows",
      ip: "127.0.0.1",
      createdAt: SESSIONS[0].createdAt.toISOString(),
      lastUsedAt: SESSIONS[0].lastUsedAt!.toISOString(),
      current: true,
    });
    expect(data[1]).toEqual({
      id: "rt-2",
      device: "Safari em iOS",
      ip: "10.0.0.5",
      createdAt: SESSIONS[1].createdAt.toISOString(),
      lastUsedAt: "Nunca",
      current: false,
    });
    // Token nunca é exposto
    expect(JSON.stringify(data)).not.toContain("token");
  });

  it("sem sessões → array vazio", async () => {
    h.prisma.refreshToken.findMany.mockResolvedValueOnce([]);

    const res = await getSessions(makeGetRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });
});

describe("DELETE /api/auth/sessions/[id]", () => {
  it("sem autenticação → 401", async () => {
    h.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await deleteOneSession(makeDeleteRequest("rt-2"), {
      params: Promise.resolve({ id: "rt-2" }),
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
  });

  it("sessão não encontrada → 404", async () => {
    h.prisma.refreshToken.findUnique.mockResolvedValueOnce(null);

    const res = await deleteOneSession(makeDeleteRequest("rt-999"), {
      params: Promise.resolve({ id: "rt-999" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Sessão não encontrada" });
  });

  it("sessão de outro utilizador → 403", async () => {
    h.prisma.refreshToken.findUnique.mockResolvedValueOnce({
      userId: "outro-utilizador",
    });

    const res = await deleteOneSession(makeDeleteRequest("rt-2"), {
      params: Promise.resolve({ id: "rt-2" }),
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Sessão não pertence a este utilizador",
    });
  });

  it("revogar sessão própria (não atual) → 204 + audit log session_revoked", async () => {
    h.prisma.refreshToken.update.mockResolvedValueOnce({ id: "rt-2" });

    const res = await deleteOneSession(makeDeleteRequest("rt-2"), {
      params: Promise.resolve({ id: "rt-2" }),
    });

    expect(res.status).toBe(204);
    expect(h.prisma.refreshToken.update).toHaveBeenCalledWith({
      where: { id: "rt-2" },
      data: { revoked: true },
    });
    expect(h.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        action: "session_revoked",
        resource: "refresh_token",
        resourceId: "rt-2",
      })
    );
  });

  it("revogar a sessão atual → 400 (não permite)", async () => {
    h.getCurrentRefreshTokenId.mockResolvedValueOnce("rt-2");

    const res = await deleteOneSession(makeDeleteRequest("rt-2"), {
      params: Promise.resolve({ id: "rt-2" }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Não é possível terminar a sessão atual. Use logout.",
    });
    expect(h.prisma.refreshToken.update).not.toHaveBeenCalled();
    expect(h.logAudit).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/auth/sessions (todas exceto atual)", () => {
  it("sem autenticação → 401", async () => {
    h.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await deleteAllSessions(makeDeleteAllRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
  });

  it("revoga todas as sessões exceto a atual → 204 + audit log all_sessions_revoked", async () => {
    h.prisma.refreshToken.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await deleteAllSessions(makeDeleteAllRequest());

    expect(res.status).toBe(204);
    expect(h.prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        revoked: false,
        id: { not: "rt-1" },
      },
      data: { revoked: true },
    });
    expect(h.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        action: "all_sessions_revoked",
        resource: "refresh_token",
        resourceId: "user-1",
      })
    );
  });

  it("sem sessão atual → revoga todas", async () => {
    h.getCurrentRefreshTokenId.mockResolvedValueOnce(null);
    h.prisma.refreshToken.updateMany.mockResolvedValueOnce({ count: 2 });

    const res = await deleteAllSessions(makeDeleteAllRequest());

    expect(res.status).toBe(204);
    expect(h.prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        revoked: false,
        // id filter omitted when there's no current session — revoga tudo
      },
      data: { revoked: true },
    });
  });
});
