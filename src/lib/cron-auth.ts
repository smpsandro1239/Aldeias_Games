// Autorização de cron jobs (Vercel Cron e invocações agendadas internas).
// A Vercel envia `Authorization: Bearer ${CRON_SECRET}`; invocações legacy
// usam o header `x-cron-secret`. Ambos são aceites, com comparação em
// tempo constante. Sem CRON_SECRET configurado, nada é autorizado.

export const CRON_ROUTE_PATHS = new Set([
  "/api/euromilhoes/recorrentes",
  "/api/rgpd/anonimizacao",
  "/api/rgpd/purga",
  "/api/rate-limits/cleanup",
  "/api/cron/cleanup-tokens",
  "/api/eventos/process-recurring",
]);

function secretEquals(candidate: string, expected: string): boolean {
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export function isCronRequestAuthorized(request: { headers: Headers }): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const headerSecret = request.headers.get("x-cron-secret");
  if (headerSecret && secretEquals(headerSecret, secret)) return true;

  const auth = request.headers.get("authorization");
  return Boolean(auth && secretEquals(auth, `Bearer ${secret}`));
}
