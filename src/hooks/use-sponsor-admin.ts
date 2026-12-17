"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";

interface ConfiguracaoPlataforma {
  feePercentagem?: number;
  feeMinimoCents?: number;
}

interface Aldeia {
  id: string;
  nome: string;
  tipoOrganizacao?: string;
  email?: string;
  patrocinioEnabled?: boolean;
}

interface PatrocinadorJogo {
  id: string;
  nome: string;
  valorPagoCents: number;
  feeCents: number;
  categoria?: string;
  aldeiaId?: string;
  feePaga?: boolean;
  posicao?: string;
  dataInicio?: string;
  dataFim?: string;
  feeReferencia?: string;
  feePagaAt?: string;
}

interface SponsorAdminData {
  configuracao: ConfiguracaoPlataforma;
  aldeias: Aldeia[];
  patrocinios: PatrocinadorJogo[];
  totals: {
    count: number;
    valorPagoTotalCents: number;
    feeTotalCents: number;
    feePendenteCents: number;
  };
}

export function useSponsorAdminData() {
  const [data, setData] = useState<SponsorAdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const resConfig = await fetch("/api/superadmin/configuracao");
      const resAldeias = await fetch("/api/superadmin/aldeias");
      const resPatrocinios = await fetch("/api/superadmin/patrocinios");

      const configJson = await resConfig.json();
      const aldeiasJson = await resAldeias.json();
      const patrociniosJson = await resPatrocinios.json();

      if (!resConfig.ok) throw new Error("Erro configuração");
      if (!resAldeias.ok) throw new Error("Erro aldeias");
      if (!resPatrocinios.ok) throw new Error("Erro patrocínios");

      setData({
        configuracao: configJson,
        aldeias: aldeiasJson.data || [],
        patrocinios: patrociniosJson.data || [],
        totals: patrociniosJson.totals || {
          count: 0,
          valorPagoTotalCents: 0,
          feeTotalCents: 0,
          feePendenteCents: 0,
        },
      });
    } catch {
      setError("Erro desconhecido ao carregar dados de patrocínios");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData };
}