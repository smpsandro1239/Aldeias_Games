"use client";
import { useEffect, useState } from "react";
export type SponsorPosition = "TOPO" | "RODAPE" | "LATERAL" | "ALL";
export type Sponsor = { nome: string; logoUrl: string; url: string | null; posicao: SponsorPosition; estado?: "ACTIVO" | "PENDENTE" | "SUSPENSO" | "REMOVIDO" };
const responseCache = new Map<string, Promise<Sponsor[] | null>>();
async function fetchSponsors(jogoId: string): Promise<Sponsor[] | null> {
  const cached = responseCache.get(jogoId);
  if (cached) return cached;
  const request = fetch(`/api/jogos/${encodeURIComponent(jogoId)}/patrocinio`).then(async (response) => {
    if (!response.ok) throw new Error("Não foi possível carregar os patrocínios");
    return response.json() as Promise<Sponsor[] | null>;
  }).catch((error) => { responseCache.delete(jogoId); throw error; });
  responseCache.set(jogoId, request);
  return request;
}
export function useSponsor(jogoId: string | null | undefined, posicao: Exclude<SponsorPosition, "ALL">): Sponsor | null {
  const [sponsor, setSponsor] = useState<Sponsor | null>(null);
  useEffect(() => {
    let active = true;
    setSponsor(null);
    if (!jogoId) return () => { active = false; };
    fetchSponsors(jogoId).then((sponsors) => {
      if (!active || !Array.isArray(sponsors)) return;
      const match = sponsors.find((item) => (item.posicao === posicao || item.posicao === "ALL") && (!item.estado || item.estado === "ACTIVO"));
      setSponsor(match ?? null);
    }).catch((error) => { console.error("[F7] Erro ao carregar patrocínio:", error); if (active) setSponsor(null); });
    return () => { active = false; };
  }, [jogoId, posicao]);
  return sponsor;
}
