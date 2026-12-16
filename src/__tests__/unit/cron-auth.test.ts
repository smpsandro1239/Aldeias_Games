// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { isCronRequestAuthorized, CRON_ROUTE_PATHS } from "@/lib/cron-auth";

const SECRET = "cron-unit-test-secret-0123456789";

function reqWith(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe("cron-auth", () => {
  const original = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("aceita Authorization Bearer com o segredo correcto (formato Vercel Cron)", () => {
    expect(isCronRequestAuthorized(reqWith({ authorization: `Bearer ${SECRET}` }))).toBe(true);
  });

  it("aceita header x-cron-secret correcto (invocações legacy/internas)", () => {
    expect(isCronRequestAuthorized(reqWith({ "x-cron-secret": SECRET }))).toBe(true);
  });

  it("rejeita segredo errado em ambos os headers", () => {
    expect(isCronRequestAuthorized(reqWith({ authorization: "Bearer errado" }))).toBe(false);
    expect(isCronRequestAuthorized(reqWith({ "x-cron-secret": "errado" }))).toBe(false);
  });

  it("rejeita pedidos sem credenciais de cron", () => {
    expect(isCronRequestAuthorized(reqWith({}))).toBe(false);
    expect(isCronRequestAuthorized(reqWith({ authorization: "Bearer" }))).toBe(false);
  });

  it("fail-closed quando CRON_SECRET não está configurado", () => {
    delete process.env.CRON_SECRET;
    expect(isCronRequestAuthorized(reqWith({ authorization: "Bearer qualquer" }))).toBe(false);
    expect(isCronRequestAuthorized(reqWith({ "x-cron-secret": "qualquer" }))).toBe(false);
  });

  it("rejeita segredo vazio configurado", () => {
    process.env.CRON_SECRET = "";
    expect(isCronRequestAuthorized(reqWith({ "x-cron-secret": "" }))).toBe(false);
  });

  it("lista exactamente os paths de cron conhecidos", () => {
    expect([...CRON_ROUTE_PATHS].sort()).toEqual(
      [
        "/api/cron/cleanup-tokens",
        "/api/eventos/process-recurring",
        "/api/euromilhoes/recorrentes",
        "/api/rate-limits/cleanup",
        "/api/rgpd/anonimizacao",
        "/api/rgpd/purga",
      ].sort()
    );
  });
});
