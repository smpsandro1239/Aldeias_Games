// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { PermissionKey, PosicaoPatrocinio, EstadoPatrocinio } from "@prisma/client";
import { AUTH_COOKIE_NAME, generateToken } from "@/lib/auth";
import { uploadSponsorLogo } from "@/lib/sponsorship/blob";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const hasRealBlobToken = Boolean(
  process.env.BLOB_READ_WRITE_TOKEN &&
  process.env.BLOB_READ_WRITE_TOKEN !== "f7-postgres-test-blob-token"
);
const PREFIX = `test-f7-blob-real-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=",
  "base64",
);
let prisma: Awaited<ReturnType<typeof getPostgresPrisma>>;
let sequence = 0;

const uploadedUrls: string[] = [];

async function seedFixture() {
  sequence += 1;
  const slug = `${PREFIX}-aldeia-${sequence}`;
  const aldeia = await prisma.aldeia.create({
    data: { nome: slug, slug, tipoOrganizacao: "aldeia", patrocinioEnabled: true },
  });
  const user = await prisma.user.create({
    data: {
      nome: `${slug}-admin`, email: `${slug}-admin@example.test`,
      password: "integration-test-hash", role: "aldeia_admin", aldeiaId: aldeia.id,
    },
  });
  const permission = await prisma.permission.findUniqueOrThrow({
    where: { key: PermissionKey.MANAGE_ALDEIA },
  });
  await prisma.userPermission.create({
    data: { userId: user.id, permissionId: permission.id, aldeiaId: aldeia.id, allow: true },
  });
  await prisma.twoFactorAuth.create({
    data: { userId: user.id, secret: "f7-real-blob-test-secret", enabled: true },
  });
  const token = await generateToken({
    userId: user.id, email: user.email, role: user.role,
    aldeiaId: user.aldeiaId, mfaVerified: true,
  });
  const eventoSlug = `${PREFIX}-evento-${sequence}`;
  const evento = await prisma.evento.create({
    data: {
      nome: eventoSlug, slug: eventoSlug,
      dataInicio: new Date(Date.now() - 60_000),
      dataFim: new Date(Date.now() + 86_400_000),
      aldeiaId: aldeia.id,
    },
  });
  const jogo = await prisma.jogo.create({
    data: {
      nome: `${eventoSlug}-rifa`, tipo: "rifa", configuracao: "{}",
      precoCents: 500, stockInicial: 10, stockAtual: 10,
      eventoId: evento.id, aldeiaId: aldeia.id,
    },
  });
  return { aldeia, jogo, token };
}

async function request(
  method: string,
  url: string,
  token: string,
  body?: FormData | string,
) {
  const headers = new Headers({ cookie: `${AUTH_COOKIE_NAME}=${token}` });
  if (typeof body === "string") headers.set("content-type", "application/json");
  return new NextRequest(url, { method, headers, body });
}

function sponsorForm(posicao = "TOPO", bytes: Buffer = PNG_1X1) {
  const form = new FormData();
  form.set("nome", `${PREFIX}-patrocinador-${sequence++}`);
  form.set("categoria", "RESTAURACAO");
  form.set("valorPagoCents", "5000");
  form.set("posicao", posicao);
  form.set("dataInicio", new Date(Date.now() - 60_000).toISOString());
  form.set("dataFim", new Date(Date.now() + 86_400_000).toISOString());
  form.set("logo", new File([new Uint8Array(bytes)], `logo-${sequence}.png`, { type: "image/png" }));
  return form;
}

async function postLogo(jogoId: string, token: string, posicao = "TOPO", bytes: Buffer = PNG_1X1) {
  const { POST } = await import("@/app/api/jogos/[id]/patrocinio/route");
  return POST(
    await request("POST", `http://localhost/api/jogos/${jogoId}/patrocinio`, token, sponsorForm(posicao, bytes)),
    { params: Promise.resolve({ id: jogoId }) },
  );
}

async function seedExistingSponsor(jogoId: string, aldeiaId: string) {
  sequence += 1;
  return prisma.patrocinadorJogo.create({
    data: {
      jogoId,
      aldeiaId,
      nome: `${PREFIX}-patch-sponsor-${sequence}`,
      categoria: "RESTAURACAO",
      posicao: PosicaoPatrocinio.TOPO,
      estado: EstadoPatrocinio.ATIVO,
      valorPagoCents: 5000,
      feePercentagemAplicada: 15,
      feeMinimoAplicadoCents: 1000,
      feeCents: 1000,
      dataInicio: new Date(Date.now() - 60_000),
      dataFim: new Date(Date.now() + 86_400_000),
      logoUrl: "https://blob.test/original-sponsor-logo.png",
      logoBlobKey: `sponsors/${jogoId}/original-sponsor-logo.png`,
    },
  });
}

async function patchLogo(jogoId: string, sponsorId: string, token: string, bytes: Buffer) {
  const form = new FormData();
  form.set("patrocinadorId", sponsorId);
  // PATCH schema requires at least one editable metadata field as well as a logo.
  // Keep the description unchanged in the DB because invalid files fail before the transaction.
  form.set("descricao", "must-not-be-persisted-on-invalid-logo");
  form.set("logo", new File([new Uint8Array(bytes)], "replacement-logo.png", { type: "image/png" }));
  const { PATCH } = await import("@/app/api/jogos/[id]/patrocinio/route");
  return PATCH(
    await request("PATCH", `http://localhost/api/jogos/${jogoId}/patrocinio`, token, form),
    { params: Promise.resolve({ id: jogoId }) },
  );
}

async function patchLogoOnly(jogoId: string, sponsorId: string, token: string) {
  const form = new FormData();
  form.set("patrocinadorId", sponsorId);
  form.set("logo", new File([new Uint8Array(PNG_1X1)], "logo-only-replacement.png", { type: "image/png" }));
  const { PATCH } = await import("@/app/api/jogos/[id]/patrocinio/route");
  return PATCH(
    await request("PATCH", `http://localhost/api/jogos/${jogoId}/patrocinio`, token, form),
    { params: Promise.resolve({ id: jogoId }) },
  );
}

describe("F7 Blob integration — real Vercel Blob", () => {
  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    process.env.JWT_SECRET ||= "F7-real-blob-integration-secret-2026-12-20";
    process.env.BLOB_READ_WRITE_TOKEN ||= "f7-invalid-upload-test-token";
  });

  afterEach(async () => {
    if (uploadedUrls.length === 0) return;
    const pending = [...uploadedUrls];
    let cleaned = false;
    try {
      const { del } = await import("@vercel/blob");
      await del(pending);
      cleaned = true;
    } catch (err) {
      console.error("Per-test Blob cleanup failed; afterAll will retry:", pending, err);
    } finally {
      if (cleaned) {
        for (const url of pending) {
          const index = uploadedUrls.indexOf(url);
          if (index >= 0) uploadedUrls.splice(index, 1);
        }
      }
    }
  });

  afterAll(async () => {
    if (uploadedUrls.length > 0) {
      try {
        const { del } = await import("@vercel/blob");
        await del(uploadedUrls);
      } catch (err) {
        console.error("Blob cleanup failed:", uploadedUrls, err);
      }
    }
    if (prisma) {
      try {
        const aldeias = await prisma.aldeia.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
        const aldeiaIds = aldeias.map((row) => row.id);
        if (aldeiaIds.length) {
          const sponsors = await prisma.patrocinadorJogo.findMany({ where: { aldeiaId: { in: aldeiaIds } }, select: { id: true } });
          const sponsorIds = sponsors.map((row) => row.id);
          if (sponsorIds.length) {
            await prisma.patrocinadorLogoCleanup.deleteMany({ where: { patrocinadorId: { in: sponsorIds } } });
            await prisma.patrocinadorJogo.deleteMany({ where: { id: { in: sponsorIds } } });
          }
        }
        await cleanupTestData(PREFIX);
      } finally {
        await teardownPostgresTestDatabase();
      }
    }
  });

  it.skipIf(!hasRealBlobToken)("Scenario 1 — uploads a real blob via POST multipart and returns accessible URL", async () => {
    const { jogo, token } = await seedFixture();
    const response = await postLogo(jogo.id, token);
    expect(response.status).toBe(201);
    const payload = await response.json();
    const logoUrl = payload.data.logoUrl as string;
    expect(logoUrl).toMatch(/^https:\/\//);
    uploadedUrls.push(logoUrl);
    const head = await fetch(logoUrl, { method: "HEAD" });
    expect(head.status).toBe(200);
  });

  it.skipIf(!hasRealBlobToken)("Scenario 2 — database association and public GET expose the same live logo URL", async () => {
    const { jogo, token } = await seedFixture();
    const response = await postLogo(jogo.id, token);
    expect(response.status).toBe(201);
    const payload = await response.json();
    const logoUrl = payload.data.logoUrl as string;
    uploadedUrls.push(logoUrl);
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: payload.data.id } });
    expect(persisted.logoUrl).toBe(logoUrl);
    const { GET } = await import("@/app/api/jogos/[id]/patrocinio/route");
    const publicResponse = await GET(
      new NextRequest(`http://localhost/api/jogos/${jogo.id}/patrocinio`),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(publicResponse.status).toBe(200);
    expect((await publicResponse.json()).map((row: { logoUrl: string }) => row.logoUrl)).toContain(logoUrl);
    expect((await fetch(logoUrl, { method: "HEAD" })).status).toBe(200);
  });

  it.skipIf(!hasRealBlobToken)("Scenario 3 — DELETE marks sponsor removed and schedules asynchronous Blob cleanup", async () => {
    const { jogo, token } = await seedFixture();
    const response = await postLogo(jogo.id, token);
    expect(response.status).toBe(201);
    const payload = await response.json();
    const logoUrl = payload.data.logoUrl as string;
    uploadedUrls.push(logoUrl);
    const { DELETE } = await import("@/app/api/jogos/[id]/patrocinio/route");
    const removed = await DELETE(
      await request("DELETE", `http://localhost/api/jogos/${jogo.id}/patrocinio`, token, JSON.stringify({ patrocinadorId: payload.data.id })),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(removed.status).toBe(200);
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: payload.data.id } });
    expect(persisted.estado).toBe(EstadoPatrocinio.REMOVIDO);
    const cleanup = await prisma.patrocinadorLogoCleanup.findFirst({
      where: { patrocinadorId: payload.data.id, blobKey: payload.data.logoBlobKey },
    });
    expect(cleanup).not.toBeNull();
    expect(cleanup?.deleteAfter.getTime()).toBeGreaterThan(Date.now());
    // Delete regista cleanup assíncrono via PatrocinadorLogoCleanup; teste valida o registo, não a remoção imediata do blob.
  });

  it("Scenario 4a — rejects invalid image payloads before any Blob API call", async () => {
    const oversized = Buffer.concat([PNG_1X1, Buffer.alloc(200 * 1024)]);
    await expect(uploadSponsorLogo(oversized, "oversized.png", "fixture-game"))
      .rejects.toThrow(/menos de 200 KB/);
    await expect(uploadSponsorLogo(Buffer.from("not-an-image"), "invalid.png", "fixture-game"))
      .rejects.toThrow(/Formato de logótipo inválido/);
    const zeroDimensions = Buffer.from(PNG_1X1);
    zeroDimensions.writeUInt32BE(0, 16);
    zeroDimensions.writeUInt32BE(0, 20);
    await expect(uploadSponsorLogo(zeroDimensions, "zero-dimensions.png", "fixture-game"))
      .rejects.toThrow(/Dimensões de imagem inválidas/);
  });

  it("Scenario 4d — POST returns HTTP 413 for a logo at or above the 200 KB limit", async () => {
    const { jogo, token } = await seedFixture();
    const oversized = Buffer.concat([PNG_1X1, Buffer.alloc(200 * 1024)]);
    const response = await postLogo(jogo.id, token, "TOPO", oversized);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: "too_large" });
  });

  it("Scenario 4e — POST returns HTTP 400 for a non-image logo", async () => {
    const { jogo, token } = await seedFixture();
    const response = await postLogo(jogo.id, token, "TOPO", Buffer.from("not-an-image"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_format" });
  });

  it("Scenario 4f — POST returns HTTP 400 for invalid image dimensions", async () => {
    const { jogo, token } = await seedFixture();
    const zeroDimensions = Buffer.from(PNG_1X1);
    zeroDimensions.writeUInt32BE(0, 16);
    zeroDimensions.writeUInt32BE(0, 20);
    const response = await postLogo(jogo.id, token, "TOPO", zeroDimensions);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_dimensions" });
  });

  it.skipIf(!hasRealBlobToken)("Scenario 4j — PATCH accepts a logo-only update and preserves metadata", async () => {
    const { aldeia, jogo, token } = await seedFixture();
    const sponsor = await seedExistingSponsor(jogo.id, aldeia.id);
    const originalMetadata = {
      nome: sponsor.nome,
      categoria: sponsor.categoria,
      descricao: sponsor.descricao,
      websiteUrl: sponsor.websiteUrl,
      valorPagoCents: sponsor.valorPagoCents,
      posicao: sponsor.posicao,
      dataInicio: sponsor.dataInicio,
      dataFim: sponsor.dataFim,
    };

    const response = await patchLogoOnly(jogo.id, sponsor.id, token);

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.logoUrl).toMatch(/^https:\/\//);
    expect(payload.data.logoUrl).not.toBe(sponsor.logoUrl);
    expect(payload.data.logoBlobKey).not.toBe(sponsor.logoBlobKey);
    uploadedUrls.push(payload.data.logoUrl);
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
    expect({
      nome: persisted.nome,
      categoria: persisted.categoria,
      descricao: persisted.descricao,
      websiteUrl: persisted.websiteUrl,
      valorPagoCents: persisted.valorPagoCents,
      posicao: persisted.posicao,
      dataInicio: persisted.dataInicio,
      dataFim: persisted.dataFim,
    }).toEqual(originalMetadata);
    expect(persisted.logoUrl).toBe(payload.data.logoUrl);
    expect(persisted.logoBlobKey).toBe(payload.data.logoBlobKey);
    const cleanup = await prisma.patrocinadorLogoCleanup.findFirst({
      where: { patrocinadorId: sponsor.id, blobKey: sponsor.logoBlobKey },
    });
    expect(cleanup).not.toBeNull();
  });

  it("Scenario 4k — PATCH without metadata or logo remains HTTP 400", async () => {
    const { aldeia, jogo, token } = await seedFixture();
    const sponsor = await seedExistingSponsor(jogo.id, aldeia.id);
    const form = new FormData();
    form.set("patrocinadorId", sponsor.id);
    const { PATCH } = await import("@/app/api/jogos/[id]/patrocinio/route");

    const response = await PATCH(
      await request("PATCH", `http://localhost/api/jogos/${jogo.id}/patrocinio`, token, form),
      { params: Promise.resolve({ id: jogo.id }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Indica pelo menos um campo (metadados ou logótipo).",
    });
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
    expect(persisted.logoUrl).toBe(sponsor.logoUrl);
    expect(persisted.logoBlobKey).toBe(sponsor.logoBlobKey);
  });

  it("Scenario 4g — PATCH returns HTTP 413 for an oversized replacement logo and preserves the original", async () => {
    const { aldeia, jogo, token } = await seedFixture();
    const sponsor = await seedExistingSponsor(jogo.id, aldeia.id);
    const original = { logoUrl: sponsor.logoUrl, logoBlobKey: sponsor.logoBlobKey };
    const oversized = Buffer.concat([PNG_1X1, Buffer.alloc(200 * 1024)]);

    const response = await patchLogo(jogo.id, sponsor.id, token, oversized);

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: "too_large" });
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
    expect(persisted.logoUrl).toBe(original.logoUrl);
    expect(persisted.logoBlobKey).toBe(original.logoBlobKey);
  });

  it("Scenario 4h — PATCH returns HTTP 400 for a non-image replacement logo and preserves the original", async () => {
    const { aldeia, jogo, token } = await seedFixture();
    const sponsor = await seedExistingSponsor(jogo.id, aldeia.id);
    const original = { logoUrl: sponsor.logoUrl, logoBlobKey: sponsor.logoBlobKey };

    const response = await patchLogo(jogo.id, sponsor.id, token, Buffer.from("not-an-image"));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_format" });
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
    expect(persisted.logoUrl).toBe(original.logoUrl);
    expect(persisted.logoBlobKey).toBe(original.logoBlobKey);
  });

  it("Scenario 4i — PATCH returns HTTP 400 for invalid replacement dimensions and preserves the original", async () => {
    const { aldeia, jogo, token } = await seedFixture();
    const sponsor = await seedExistingSponsor(jogo.id, aldeia.id);
    const original = { logoUrl: sponsor.logoUrl, logoBlobKey: sponsor.logoBlobKey };
    const zeroDimensions = Buffer.from(PNG_1X1);
    zeroDimensions.writeUInt32BE(0, 16);
    zeroDimensions.writeUInt32BE(0, 20);

    const response = await patchLogo(jogo.id, sponsor.id, token, zeroDimensions);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_dimensions" });
    const persisted = await prisma.patrocinadorJogo.findUniqueOrThrow({ where: { id: sponsor.id } });
    expect(persisted.logoUrl).toBe(original.logoUrl);
    expect(persisted.logoBlobKey).toBe(original.logoBlobKey);
  });

  it.skipIf(!hasRealBlobToken)("Scenario 4b — real HTTP 409 conflict cleans the just-uploaded Blob", async () => {
    const { jogo, token } = await seedFixture();
    const first = await postLogo(jogo.id, token, "TOPO");
    expect(first.status).toBe(201);
    const firstPayload = await first.json();
    uploadedUrls.push(firstPayload.data.logoUrl);

    const second = await postLogo(jogo.id, token, "ALL");
    expect(second.status).toBe(409);
    const rows = await prisma.patrocinadorJogo.findMany({ where: { jogoId: jogo.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(firstPayload.data.id);
    // POST conflict invokes del(uploadedBlobKey); prove the second object is no longer publicly reachable.
    const secondKeyPrefix = `sponsors/${jogo.id}/`;
    const { list } = await import("@vercel/blob");
    const remaining = await list({ prefix: secondKeyPrefix });
    expect(remaining.blobs.some((blob) => blob.pathname !== firstPayload.data.logoBlobKey)).toBe(false);
  });

  it.skipIf(!hasRealBlobToken)("Scenario 4c — deleting a never-created path in the real test store is handled by the SDK", async () => {
    const { jogo, token } = await seedFixture();
    const response = await postLogo(jogo.id, token);
    expect(response.status).toBe(201);
    const payload = await response.json();
    uploadedUrls.push(payload.data.logoUrl);
    const absentUrl = new URL(payload.data.logoUrl);
    absentUrl.pathname = `/sponsors/${jogo.id}/${PREFIX}-never-existed.png`;
    const { del } = await import("@vercel/blob");
    await expect(del(absentUrl.toString())).resolves.toBeUndefined();
  });

  it.skipIf(!hasRealBlobToken)("Scenario 5 — every active logo created in the isolated fixture remains reachable", async () => {
    const { jogo, token } = await seedFixture();
    const first = await postLogo(jogo.id, token, "TOPO");
    expect(first.status).toBe(201);
    const firstPayload = await first.json();
    uploadedUrls.push(firstPayload.data.logoUrl);
    const second = await postLogo(jogo.id, token, "LATERAL");
    expect(second.status).toBe(201);
    const secondPayload = await second.json();
    uploadedUrls.push(secondPayload.data.logoUrl);
    const active = await prisma.patrocinadorJogo.findMany({
      where: { id: { in: [firstPayload.data.id, secondPayload.data.id] }, estado: EstadoPatrocinio.ATIVO },
    });
    expect(active).toHaveLength(2);
    for (const sponsor of active) {
      expect(sponsor.logoUrl).toBeTruthy();
      expect((await fetch(sponsor.logoUrl!, { method: "HEAD" })).status).toBe(200);
    }
  });
});
