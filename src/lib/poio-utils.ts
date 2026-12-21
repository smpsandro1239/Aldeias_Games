export interface Coordenada {
  letra: string;
  numero: number;
}

export interface PoioConfigNormalized {
  letras: string[];
  numerosPorLetra: number;
  x: number;
  y: number;
}

// Config de poio normalizada: letras/numerosPorLetra/dimensoesCampo são
// gerados automaticamente quando ausentes (jogos legacy criados sem config).
// - letras: A..Z (recicladas além de 26 colunas: "A1", "B1", ...)
// - numerosPorLetra: y (linhas do campo)
export function normalizePoioConfig(
  config: Record<string, unknown> | null | undefined,
  dimensoesCampo?: string | null
): PoioConfigNormalized {
  const cfg = config || {};
  let x = 10;
  let y = 10;

  if (dimensoesCampo) {
    try {
      const dims = JSON.parse(dimensoesCampo);
      if (dims && typeof dims.x === 'number' && typeof dims.y === 'number') {
        x = dims.x;
        y = dims.y;
      }
    } catch { /* ignore */ }
  }

  const letrasConfig = Array.isArray(cfg.letras) ? cfg.letras : [];
  const letras =
    letrasConfig.length > 0
      ? letrasConfig.map(String)
      : generateLetras(x);

  const numerosPorLetra =
    typeof cfg.numerosPorLetra === 'number'
      ? cfg.numerosPorLetra
      : y;

  return { letras, numerosPorLetra, x, y };
}

export function generateLetras(x: number): string[] {
  const base = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
  const out: string[] = [];
  for (let i = 0; i < x; i++) {
    out.push(base[i % 26] + (i >= 26 ? Math.floor(i / 26) + 1 : ''));
  }
  return out;
}

// Aceita {letra, numero} (novo formato) ou {x, y} (legacy) e normaliza
// internamente para letra/numero. Devolve null se a coordenada for inválida.
export function normalizeCoordenada(c: any): Coordenada | null {
  if (!c || typeof c !== 'object') return null;

  if (typeof c.letra === 'string' && typeof c.numero === 'number') {
    return { letra: c.letra.toUpperCase(), numero: c.numero };
  }
  if (typeof c.x === 'number' && typeof c.y === 'number') {
    return { letra: String.fromCharCode(64 + c.x), numero: c.y };
  }
  return null;
}

export function coordenadaKey(c: Coordenada): string {
  return `${c.letra}-${c.numero}`;
}

// id 1-based do quadrado (como a página apresenta): col = (id-1) % x,
// linha = floor((id-1)/x); letra = letras[col], numero = linha + 1
export function squareIdToCoord(id: number, cfg: PoioConfigNormalized): Coordenada {
  const col = (id - 1) % cfg.x;
  const row = Math.floor((id - 1) / cfg.x);
  return { letra: cfg.letras[col] ?? String.fromCharCode(64 + col + 1), numero: row + 1 };
}

export function coordToSquareId(c: Coordenada, cfg: PoioConfigNormalized): number | null {
  const col = cfg.letras.indexOf(c.letra);
  if (col < 0 || c.numero < 1 || c.numero > cfg.numerosPorLetra) return null;
  return (c.numero - 1) * cfg.x + col + 1;
}

/** Compara dados persistidos de uma participação com a coordenada vencedora.
 * Aceita o formato canónico no root/array e o formato legacy {x,y} no array.
 * O formato legacy usa o índice 1-based da tabela de letras do jogo.
 */
export function matchesPoioWinningCoordinate(
  dadosParticipacao: unknown,
  winning: Coordenada,
  letrasConfig?: string[]
): boolean {
  if (!dadosParticipacao || typeof dadosParticipacao !== 'object') return false;
  const dados = dadosParticipacao as Record<string, unknown>;
  const candidates = [dados, ...(Array.isArray(dados.coordenadas) ? dados.coordenadas : [])];
  return candidates.some((candidate) => {
    let normalized: Coordenada | null = null;
    if (candidate && typeof candidate === 'object'
      && typeof (candidate as any).x === 'number'
      && typeof (candidate as any).y === 'number') {
      const x = (candidate as any).x;
      normalized = {
        letra: Array.isArray(letrasConfig) && letrasConfig.length > 0
          ? letrasConfig[x - 1]
          : normalizeCoordenada(candidate)?.letra ?? '',
        numero: (candidate as any).y,
      };
      if (!normalized.letra) return false;
    } else if (candidate && typeof candidate === 'object'
      && typeof (candidate as any).letra === 'string'
      && typeof (candidate as any).numero === 'number') {
      const rawLetter = (candidate as any).letra as string;
      const configuredLetter = Array.isArray(letrasConfig) && letrasConfig.length > 0
        ? letrasConfig.find((letter) => letter === rawLetter)
          ?? letrasConfig.find((letter) => String(letter).toLocaleUpperCase() === rawLetter.toLocaleUpperCase())
        : undefined;
      normalized = {
        // Preserva exactamente letras configuradas (incluindo α/β/γ); para
        // configurações ASCII mantém a equivalência case-insensitive histórica.
        letra: configuredLetter ?? (Array.isArray(letrasConfig) && letrasConfig.length > 0
          ? rawLetter.toLocaleUpperCase()
          : rawLetter.toUpperCase()),
        numero: (candidate as any).numero,
      };
    } else {
      normalized = normalizeCoordenada(candidate);
    }
    return normalized?.letra === winning.letra && normalized.numero === winning.numero;
  });
}
