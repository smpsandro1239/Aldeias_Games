/**
 * Cálculo de rentabilidade de jogos — fonte única de verdade.
 * Usado por POST /api/jogos e pelos testes unitários.
 *
 * Nota: ainda opera em euros (Float legado). A migração para cêntimos
 * (ver DEV_ROADMAP P1-1 e src/lib/money.ts) deve passar por aqui.
 */

export interface PremioRentabilidadeInput {
  percentagem?: number;
  valorDinheiroAlternative?: number;
  nome?: string;
  valor?: number;
}

export interface CalcularRentabilidadeData {
  preco?: number;
  stockInicial?: number;
  premios?: PremioRentabilidadeInput[];
  dimensoesCampo?: string;
  custoQuadrado?: number;
  valorCompraVaca?: number;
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

  const preco = dados.preco || 0;
  const stock = dados.stockInicial || 0;
  resultado.receitaEsperada = preco * stock;

  if (tipo === 'raspadinha') {
    const premios = dados.premios || [];
    resultado.percentagemTotalPremios = premios.reduce(
      (acc, p) => acc + (p.percentagem || 0),
      0,
    );
    resultado.custoMedioPrevisto = premios.reduce(
      (acc, p) =>
        acc + ((p.valorDinheiroAlternative || 0) * (p.percentagem || 0)) / 100,
      0,
    );
    resultado.lucroLiquidoPrevisto =
      resultado.receitaEsperada - resultado.custoMedioPrevisto * stock;
    resultado.lucroMinimoPercent =
      resultado.receitaEsperada > 0
        ? (resultado.lucroLiquidoPrevisto / resultado.receitaEsperada) * 100
        : 0;
  } else if (tipo === 'rifa' || tipo === 'tombola') {
    const premios = dados.premios || [];
    const custoTotalPremios = premios.reduce(
      (acc, p) => acc + (p.valorDinheiroAlternative || 0),
      0,
    );
    resultado.lucroLiquidoPrevisto = resultado.receitaEsperada - custoTotalPremios;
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
    const custoQuadrado = dados.custoQuadrado || 0;
    const valorCompraVaca = dados.valorCompraVaca || 0;
    resultado.receitaEsperada = totalQuadrados * custoQuadrado;
    resultado.lucroLiquidoPrevisto = resultado.receitaEsperada - valorCompraVaca;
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
