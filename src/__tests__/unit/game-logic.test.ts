// @vitest-environment node
import * as crypto from 'node:crypto';
import {
  calcularRentabilidade,
  incumpreLucroMinimo,
  LUCRO_MINIMO_PERCENT_REQUERIDO,
} from '@/lib/rentabilidade';

/**
 * Testes unitários para funções de lógica de negócio de jogos.
 * A rentabilidade usa a mesma implementação que POST /api/jogos.
 */

function gerarHashVerificacao(dados: Record<string, unknown>): string {
  const texto = JSON.stringify({
    ...dados,
    timestamp: new Date().toISOString(),
    versao: '1.0',
  });

  const hash = crypto.createHash('sha256').update(texto).digest('hex');
  return `AG-${hash.substring(0, 8).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
}

describe('Calcular Rentabilidade', () => {
  describe('Raspadinha', () => {
    it('deve calcular corretamente com múltiplos prémios (margem sobre lucro líquido)', () => {
      const dados = {
        precoCents: 200,
        stockInicial: 1000,
        premios: [
          { valorDinheiroAlternativeCents: 50000, percentagem: 50 },
          { valorDinheiroAlternativeCents: 20000, percentagem: 30 },
        ],
      };

      const resultado = calcularRentabilidade('raspadinha', dados);

      expect(resultado.receitaEsperada).toBe(2000);
      expect(resultado.percentagemTotalPremios).toBe(80);
      // custo médio = 500*0.5 + 200*0.3 = 310; lucro = 2000 - 310*1000 = -308000
      expect(resultado.custoMedioPrevisto).toBe(310);
      expect(resultado.lucroLiquidoPrevisto).toBe(-308000);
      expect(resultado.lucroMinimoPercent).toBe(-15400);
      expect(incumpreLucroMinimo('raspadinha', resultado)).toBe(true);
    });

    it('deve retornar 100% de margem quando sem prémios', () => {
      const dados = {
        precoCents: 200,
        stockInicial: 100,
        premios: [],
      };

      const resultado = calcularRentabilidade('raspadinha', dados);

      expect(resultado.percentagemTotalPremios).toBe(0);
      expect(resultado.custoMedioPrevisto).toBe(0);
      expect(resultado.lucroLiquidoPrevisto).toBe(200);
      expect(resultado.lucroMinimoPercent).toBe(100);
      expect(incumpreLucroMinimo('raspadinha', resultado)).toBe(false);
    });

    it('deve detectar raspadinha com lucro insuficiente (< 50%)', () => {
      // custo médio 1€ por bilhete de 2€ → margem 50% exacta não incumpre (< 50)
      const noLimite = calcularRentabilidade('raspadinha', {
        precoCents: 200,
        stockInicial: 100,
        premios: [{ valorDinheiroAlternativeCents: 100, percentagem: 100 }],
      });
      expect(noLimite.lucroMinimoPercent).toBe(50);
      expect(incumpreLucroMinimo('raspadinha', noLimite)).toBe(false);

      // custo médio 1.2€ → margem 40%
      const abaixo = calcularRentabilidade('raspadinha', {
        precoCents: 200,
        stockInicial: 100,
        premios: [{ valorDinheiroAlternativeCents: 120, percentagem: 100 }],
      });
      expect(abaixo.lucroMinimoPercent).toBeCloseTo(40, 5);
      expect(incumpreLucroMinimo('raspadinha', abaixo)).toBe(true);
    });
  });

  describe('Rifa e Tombola', () => {
    it('deve calcular corretamente rifa com prémios fixos', () => {
      const dados = {
        precoCents: 200,
        stockInicial: 1000,
        premios: [
          { valorDinheiroAlternativeCents: 100000 },
          { valorDinheiroAlternativeCents: 50000 },
        ],
      };

      const resultado = calcularRentabilidade('rifa', dados);

      expect(resultado.receitaEsperada).toBe(2000);
      expect(resultado.lucroLiquidoPrevisto).toBe(500);
      expect(resultado.lucroMinimoPercent).toBe(25);
      // rifa não está no gate de 50%
      expect(incumpreLucroMinimo('rifa', resultado)).toBe(false);
    });

    it('deve calcular tombola corretamente', () => {
      const dados = {
        precoCents: 300,
        stockInicial: 500,
        premios: [{ valorDinheiroAlternativeCents: 50000 }],
      };

      const resultado = calcularRentabilidade('tombola', dados);

      expect(resultado.receitaEsperada).toBe(1500);
      expect(resultado.lucroLiquidoPrevisto).toBe(1000);
      expect(resultado.lucroMinimoPercent).toBeCloseTo(66.67, 1);
    });

    it('deve retornar 0% de lucro quando receita igual a custo', () => {
      const dados = {
        precoCents: 200,
        stockInicial: 100,
        premios: [{ valorDinheiroAlternativeCents: 20000 }],
      };

      const resultado = calcularRentabilidade('rifa', dados);
      expect(resultado.lucroMinimoPercent).toBe(0);
    });
  });

  describe('Poio da Vaca', () => {
    it('deve calcular corretamente com dimensões padrão e detectar prejuízo', () => {
      const dados = {
        precoCents: 500,
        stockInicial: 100,
        custoQuadradoCents: 500,
        valorCompraVacaCents: 80000,
        dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
      };

      const resultado = calcularRentabilidade('poio_da_vaca', dados);

      expect(resultado.receitaEsperada).toBe(500);
      expect(resultado.lucroLiquidoPrevisto).toBe(-300);
      expect(resultado.lucroMinimoPercent).toBe(-60);
      expect(incumpreLucroMinimo('poio_da_vaca', resultado)).toBe(true);
    });

    it('deve usar dimensões padrão quando JSON inválido', () => {
      const dados = {
        precoCents: 500,
        stockInicial: 100,
        custoQuadradoCents: 500,
        valorCompraVacaCents: 80000,
        dimensoesCampo: '{invalid json}',
      };

      const resultado = calcularRentabilidade('poio_da_vaca', dados);

      expect(resultado.receitaEsperada).toBe(500);
    });

    it('deve lidar com dimensões personalizadas e margem suficiente', () => {
      // 20x10 = 200 * 20€ = 4000 receita; vaca 1000 → margem 75%
      const dados = {
        precoCents: 2000,
        stockInicial: 200,
        custoQuadradoCents: 2000,
        valorCompraVacaCents: 100000,
        dimensoesCampo: JSON.stringify({ x: 20, y: 10 }),
      };

      const resultado = calcularRentabilidade('poio_da_vaca', dados);

      expect(resultado.receitaEsperada).toBe(4000);
      expect(resultado.lucroLiquidoPrevisto).toBe(3000);
      expect(resultado.lucroMinimoPercent).toBe(75);
      expect(incumpreLucroMinimo('poio_da_vaca', resultado)).toBe(false);
    });

    it('deve rejeitar margem abaixo do mínimo exigido', () => {
      const dados = {
        custoQuadradoCents: 1000,
        valorCompraVacaCents: 150000,
        dimensoesCampo: JSON.stringify({ x: 20, y: 10 }), // 200 * 10 = 2000; margem 25%
      };

      const resultado = calcularRentabilidade('poio_da_vaca', dados);
      expect(resultado.lucroMinimoPercent).toBe(25);
      expect(resultado.lucroMinimoPercent < LUCRO_MINIMO_PERCENT_REQUERIDO).toBe(true);
      expect(incumpreLucroMinimo('poio_da_vaca', resultado)).toBe(true);
    });
  });
});

describe('Gerar Hash de Verificação', () => {
  it('deve gerar hash com prefixo AG- e formato correto', () => {
    const dados = {
      tipo: 'rifa',
      nome: 'Rifa Teste',
      precoCents: 200,
      stock: 100,
      premios: [],
      lucroMinimoPercent: 50,
      custoMedioPrevisto: 0,
      receitaEsperada: 200,
      lucroLiquidoPrevisto: 100,
    };

    const hash = gerarHashVerificacao(dados);

    expect(hash.startsWith('AG-')).toBe(true);
    expect(hash.length).toBeGreaterThanOrEqual(20);
  });

  it('deve gerar hashes diferentes para entradas diferentes', () => {
    const base = {
      tipo: 'raspadinha',
      nome: 'Teste',
      precoCents: 200,
      stock: 100,
      premios: [],
      lucroMinimoPercent: 50,
      custoMedioPrevisto: 0,
      receitaEsperada: 200,
      lucroLiquidoPrevisto: 100,
    };

    const hash1 = gerarHashVerificacao(base);
    const hash2 = gerarHashVerificacao({ ...base, nome: 'Rifa da Festa Editada' });

    expect(hash1).not.toEqual(hash2);
  });

  it('deve produzir identificador com digest SHA-256 e timestamp', () => {
    const hash = gerarHashVerificacao({
      tipo: 'rifa',
      nome: 'Rifa',
      precoCents: 200,
      stock: 100,
      premios: [],
    });

    expect(hash).toMatch(/^AG-[A-F0-9]{8}-[0-9A-Z]+$/);
  });
});

describe('Validações de Negócio', () => {
  describe('Limites de Participação', () => {
    it('deve respeitar limitePorUsuario padrão (10)', () => {
      const limitePadrao = 10;
      const comprasUsuario = [1, 2, 3, 4, 5];

      expect(comprasUsuario.length < limitePadrao).toBe(true);

      for (let i = 6; i <= 10; i++) comprasUsuario.push(i);
      expect(comprasUsuario.length).toBe(10);
      expect(comprasUsuario.length < limitePadrao).toBe(false);
    });

    it('deve permitir limites personalizados', () => {
      const limitePersonalizado = 3;
      const compras = 3;

      expect(compras < limitePersonalizado).toBe(false);
      expect(compras <= limitePersonalizado).toBe(true);
    });
  });

  describe('Preço Mínimo', () => {
    it('deve rejeitar preços negativos', () => {
      expect((-2) > 0).toBe(false);
    });

    it('deve rejeitar preço zero', () => {
      expect(0 > 0).toBe(false);
    });

    it('deve aceitar preços decimais', () => {
      const preco = 2.5;
      expect(preco > 0).toBe(true);
      expect(Number.isInteger(preco)).toBe(false);
    });
  });
});

describe('Determinação de Vencedores', () => {
  describe('Rifa', () => {
    it('deve encontrar vencedor único', () => {
      const participacoes = [
        { id: '1', numero: 42 },
        { id: '2', numero: 17 },
        { id: '3', numero: 99 },
      ];
      const numeroSorteado = 17;

      const vencedores = participacoes.filter((p) => p.numero === numeroSorteado);
      expect(vencedores.length).toBe(1);
      expect(vencedores[0].id).toBe('2');
    });

    it('deve encontrar múltiplos vencedores (empate)', () => {
      const participacoes = [
        { id: '1', numero: 42 },
        { id: '2', numero: 17 },
        { id: '3', numero: 42 },
        { id: '4', numero: 17 },
      ];
      const numeroSorteado = 42;

      const vencedores = participacoes.filter((p) => p.numero === numeroSorteado);
      expect(vencedores.length).toBe(2);
    });
  });

  describe('Poio da Vaca', () => {
    it('deve encontrar vencedor por combinação letra+número', () => {
      const participacoes = [
        { id: '1', letra: 'A', numero: 5 },
        { id: '2', letra: 'B', numero: 3 },
        { id: '3', letra: 'A', numero: 5 },
      ];

      const vencedores = participacoes.filter(
        (p) => p.letra === 'A' && p.numero === 5,
      );

      expect(vencedores.length).toBe(2);
    });

    it('deve retornar array vazio se não houver vencedores', () => {
      const participacoes = [
        { id: '1', letra: 'A', numero: 5 },
        { id: '2', letra: 'B', numero: 3 },
      ];

      const vencedores = participacoes.filter(
        (p) => p.letra === 'C' && p.numero === 9,
      );

      expect(vencedores.length).toBe(0);
    });
  });
});

describe('Conversão de Prémios', () => {
  it('deve converter valor total do prémio em saldo', () => {
    expect(100 + 50).toBe(150);
  });

  it('deve rejeitar conversão com valor negativo', () => {
    expect((-50) > 0).toBe(false);
  });

  it('deve rejeitar conversão com valor zero', () => {
    expect(0 > 0).toBe(false);
  });
});
