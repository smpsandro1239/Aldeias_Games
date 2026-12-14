"use client";

import { useEffect, useState } from "react";

export type SponsorPosition =
  | "TOPO"
  | "RODAPE"
  | "LATERAL"
  | "ALL";

export type Sponsor = {
  nome: string;
  logoUrl: string;
  url: string | null;
  posicao: SponsorPosition;
  estado?: "ACTIVO" | "PENDENTE" | "SUSPENSO" | "REMOVIDO";
};

type SponsorState = {
  jogoId: string;
  posicao: Exclude<SponsorPosition, "ALL">;
  sponsor: Sponsor | null;
};

const responseCache = new Map<
  string,
  Promise<Sponsor[] | null>
>();

const validPositions = new Set<SponsorPosition>([
  "TOPO",
  "RODAPE",
  "LATERAL",
  "ALL",
]);

const validEstados = new Set<string>([
  "ACTIVO",
  "PENDENTE",
  "SUSPENSO",
  "REMOVIDO",
]);

function isSponsor(value: unknown): value is Sponsor {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const item = value as Record<string, unknown>;

  return (
    typeof item.nome === "string" &&
    typeof item.logoUrl === "string" &&
    (typeof item.url === "string" || item.url === null) &&
    typeof item.posicao === "string" &&
    validPositions.has(item.posicao as SponsorPosition) &&
    (item.estado === undefined ||
      (typeof item.estado === "string" &&
        validEstados.has(item.estado)))
  );
}

async function fetchSponsors(
  jogoId: string
): Promise<Sponsor[] | null> {
  const cached = responseCache.get(jogoId);

  if (cached) return cached;

  const request = fetch(
    `/api/jogos/${encodeURIComponent(jogoId)}/patrocinio`
  )
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(
          "Não foi possível carregar os patrocínios"
        );
      }

      const data: unknown = await response.json();

      if (data === null) return null;

      if (!Array.isArray(data)) {
        throw new Error("Resposta inválida da API");
      }

      if (!data.every(isSponsor)) {
        throw new Error("Patrocinador inválido na resposta");
      }

      return data as Sponsor[];
    })
    .catch((error: unknown) => {
      responseCache.delete(jogoId);
      throw error;
    });

  responseCache.set(jogoId, request);

  return request;
}

export function useSponsor(
  jogoId: string | null | undefined,
  posicao: Exclude<SponsorPosition, "ALL">
): Sponsor | null {
  const [state, setState] = useState<SponsorState | null>(
    null
  );

  useEffect(() => {
    let active = true;

    if (!jogoId) {
      return () => {
        active = false;
      };
    }

    fetchSponsors(jogoId)
      .then((sponsors) => {
        if (!active) return;

        const sponsor =
          sponsors?.find(
            (item) =>
              item.posicao === posicao ||
              item.posicao === "ALL"
          ) ?? null;

        setState({
          jogoId,
          posicao,
          sponsor,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;

        console.error(
          "[F7] Erro ao carregar patrocínio:",
          error
        );

        setState({
          jogoId,
          posicao,
          sponsor: null,
        });
      });

    return () => {
      active = false;
    };
  }, [jogoId, posicao]);

  if (
    !jogoId ||
    !state ||
    state.jogoId !== jogoId ||
    state.posicao !== posicao
  ) {
    return null;
  }

  return state.sponsor;
}
