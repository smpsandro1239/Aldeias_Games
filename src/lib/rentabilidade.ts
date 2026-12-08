import { fromCents, mulCents, toCents } from '@/lib/money';

/**
 * Cálculo de rentabilidade de jogos — fonte única de verdade.
 * Usado por POST /api/jogos e pelos testes unitários.
 *
 * Aritmética monetária em cêntimos (src/lib/money.ts); resultados em euros.
 */

export interface PremioRentabilidadeInput {
  percentagem?: number;
  valorDinheiroAlternativeCents?: number;
  nome?: string;
  valor?: number;
}

export interface CalcularRentabilidadeData {
  precoCents?: number;
  stockInicial?: number;
  premios?: PremioRentabilidadeInput[];
  dimensoesCampo?: string;
  custoQuadradoCents?: number;
  valorCompraVacaCents?: number;
  [key: string]: unknown;
}

export interface RentabilidadeResultado {
  lucroMinimoPercent: number;
  custoMedioPrevisto: number;
  receitaEsperada: number;
  lucroLiquidoPrevisto: number;
  percentagemTotalPremios: number;
}

/**
 * Calcula receitas/custos esperados e margem mínima de lucro por tipo de jogo.
 * A margem `lucroMinimoPercent` é sempre (lucro líquido / receita) * 100
 * quando a receita é positiva; caso contrário 0.
 */
export function calcularRentabilidade(
  tipo: string,
  dados: CalcularRentabilidadeData,
): RentabilidadeResultado {
  const resultado: RentabilidadeResultado = {
    lucroMinimoPercent: 0,
    custoMedioPrevisto: 0,
    receitaEsperada: 0,
    lucroLiquidoPrevisto: 0,
    percentagemTotalPremios: 0,
  };

  const preco = dados.precoCents || 0;
  const stock = dados.stockInicial || 0;
  resultado.receitaEsperada = fromCents(mulCents(toCents(preco), stock));

  if (tipo === 'raspadinha') {
    const premios = dados.premios || [];
    resultado.percentagemTotalPremios = premios.reduce(
      (acc, p) => acc + (p.percentagem || 0),
      0,
    );
    resultado.custoMedioPrevisto = fromCents(
      premios.reduce(
        (acc, p) =>
          acc + mulCents(toCents(p.valorDinheiroAlternativeCents || 0), (p.percentagem || 0) / 100),
        0,
      ),
    );
    resultado.lucroLiquidoPrevisto = fromCents(
      toCents(resultado.receitaEsperada) - mulCents(toCents(resultado.custoMedioPrevisto), stock),
    );
    resultado.lucroMinimoPercent =
      resultado.receitaEsperada > 0
        ? (resultado.lucroLiquidoPrevisto / resultado.receitaEsperada) * 100
        : 0;
  } else if (tipo === 'rifa' || tipo === 'tombola') {
    const premios = dados.premios || [];
    const custoTotalPremiosCents = premios.reduce(
      (acc, p) => acc + toCents(p.valorDinheiroAlternativeCents || 0),
      0,
    );
    resultado.lucroLiquidoPrevisto = fromCents(
      toCents(resultado.receitaEsperada) - custoTotalPremiosCents,
    );
    resultado.lucroMinimoPercent =
      resultado.receitaEsperada > 0
        ? (resultado.lucroLiquidoPrevisto / resultado.receitaEsperada) * 100
        : 0;
  } else if (tipo === 'poio_da_vaca') {
    let dimensoes = { x: 10, y: 10 };
    try {
      if (dados.dimensoesCampo) {
        dimensoes = JSON.parse(dados.dimensoesCampo);
      }
    } catch {
      dimensoes = { x: 10, y: 10 };
    }
    const totalQuadrados = (dimensoes.x || 10) * (dimensoes.y || 10);
    const custoQuadrado = dados.custoQuadradoCents || 0;
    const valorCompraVaca = dados.valorCompraVacaCents || 0;
    resultado.receitaEsperada = fromCents(mulCents(toCents(custoQuadrado), totalQuadrados));
    resultado.lucroLiquidoPrevisto = fromCents(
      toCents(resultado.receitaEsperada) - toCents(valorCompraVaca),
    );
    resultado.lucroMinimoPercent =
      resultado.receitaEsperada > 0
        ? (resultado.lucroLiquidoPrevisto / resultado.receitaEsperada) * 100
        : 0;
  }

  return resultado;
}

/** Tipos de jogo sujeitos ao requisito mínimo de 50% de margem. */
export const TIPOS_COM_LUCRO_MINIMO = ['raspadinha', 'poio_da_vaca'] as const;

export const LUCRO_MINIMO_PERCENT_REQUERIDO = 50;

export function incumpreLucroMinimo(
  tipo: string,
  rentabilidade: Pick<RentabilidadeResultado, 'lucroMinimoPercent'>,
): boolean {
  return (
    TIPOS_COM_LUCRO_MINIMO.includes(tipo as (typeof TIPOS_COM_LUCRO_MINIMO)[number]) &&
    rentabilidade.lucroMinimoPercent < LUCRO_MINIMO_PERCENT_REQUERIDO
  );
}
