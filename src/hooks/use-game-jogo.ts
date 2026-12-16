"use client";

import { useState, useEffect, useCallback } from "react";

interface Jogo {
  id: string;
  nome: string;
  tipo: string;
  preco: number;
  descricao?: string;
  estado: string;
  dataInicio?: string;
  dataFim?: string;
  numeroMaximo?: number;
  premio?: number;
  percentualPremio?: number;
  valorTotalPremio?: number;
  imagemUrl?: string;
  resultado?: string;
  grelha?: unknown;
  evento?: {
    id: string;
    nome: string;
    aldeia?: {
      id: string;
      nome: string;
    };
  };
  _count?: {
    participacoes: number;
  };
}

interface UseGameJogoOptions {
  tipo: string;
  requireId?: boolean;
}

export function useGameJogo({ tipo, requireId = false }: UseGameJogoOptions) {
  const [jogo, setJogo] = useState<Jogo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJogo = useCallback(async (signal?: AbortSignal) => {
    try {
      const url = new URL(window.location.href);
      const jogoId = url.searchParams.get("id") || url.searchParams.get("jogoId");

      let apiUrl = `/api/jogos?ativos=true&tipo=${encodeURIComponent(tipo)}`;
      const idObrigatorio = Boolean(jogoId) || requireId;

      if (idObrigatorio) {
        if (!jogoId) {
          // A rejeição é assíncrona, pelo que o estado só é actualizado
          // depois da execução do effect sair da sua fase síncrona.
          await Promise.reject(new Error("ID do jogo não fornecido"));
        }
        apiUrl = `/api/jogos/${encodeURIComponent(jogoId as string)}`;
      }

      const response = await fetch(apiUrl, { signal });
      if (!response.ok) {
        throw new Error("Erro ao carregar jogo");
      }

      const data = await response.json();
      let jogoData: Jogo | null = null;

      if (Array.isArray(data)) {
        const activeGames = data.filter((g: Jogo) => g.estado === "ativo");
        jogoData = activeGames.length > 0 ? activeGames[0] : data[0] || null;
      } else if (data.data && Array.isArray(data.data)) {
        const activeGames = data.data.filter((g: Jogo) => g.estado === "ativo");
        jogoData = activeGames.length > 0 ? activeGames[0] : data.data[0] || null;
      } else if (data.data) {
        jogoData = data.data;
      } else {
        jogoData = data;
      }

      if (!signal?.aborted) {
        setJogo(jogoData);
        setError(null);
      }
    } catch (err) {
      if (!signal?.aborted) {
        console.error("Erro ao buscar jogo:", err);
        setError(err instanceof Error ? err.message : "Erro ao carregar jogo");
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [tipo, requireId]);

  const fetchJogo = useCallback(async () => {
    setLoading(true);
    setError(null);
    await loadJogo();
  }, [loadJogo]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadJogo(controller.signal));

    return () => controller.abort();
  }, [loadJogo]);

  return { jogo, loading, error, fetchJogo, setJogo };
}
