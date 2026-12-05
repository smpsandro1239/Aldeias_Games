"use client";

import {
  EUROMILHOES_MAX_SELECAO,
  EUROMILHOES_TOTAL_NUMEROS,
  EUROMILHOES_RANDOM_OPTIONS,
} from "@/lib/game-constants";

export interface JogoEuromilhoes {
  id: string;
  nome: string;
  tipo: string;
  preco: number;
  stockInicial: number;
  stockAtual: number;
  totalAngariado: number;
  totalParticipacoes: number;
  estado: string;
  descricao?: string;
  configuracao: Record<string, unknown>;
  evento?: { nome: string; aldeia?: { nome: string } };
  premios?: Array<{ id: string; nome: string; descricao?: string | null; valorDinheiroAlternative?: number | null; imagemUrl?: string | null; icon?: string; percentagem?: number }>;
}

export interface Grelha {
  id: string;
  numero: number;
  estado: string;
  numerosOcupados: string;
  premioDescricao?: string;
  premioValor?: number;
  dataSorteio?: string;
  sorteioData?: string;
  bloqueioData?: string;
  createdAt: string;
}

/** Reexportados a partir de `@/lib/game-constants` para manter imports locais estáveis. */
export const MAX_NUMEROS = EUROMILHOES_MAX_SELECAO;
export const TOTAL_NUMEROS = EUROMILHOES_TOTAL_NUMEROS;
export const RANDOM_OPTIONS = [...EUROMILHOES_RANDOM_OPTIONS];
