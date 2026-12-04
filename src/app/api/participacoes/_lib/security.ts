/**
 * Remove o resultado secreto de raspadinhas ainda não reveladas.
 *
 * O resultado só pode ser obtido pelo endpoint autenticado de revelação.
 * Esta função deve ser aplicada a todas as respostas que serializam uma
 * participação para um cliente HTTP.
 */
export function sanitizeScratchParticipation<T extends Record<string, unknown>>(
  participation: T,
): T {
  const jogo = participation.jogo as { tipo?: unknown } | null | undefined;
  if (jogo?.tipo !== 'raspadinha' || participation.revelado === true) {
    return participation;
  }

  let parsedData: Record<string, unknown> = {};
  const rawData = participation.dadosParticipacao;
  if (typeof rawData === 'string') {
    try {
      const parsed: unknown = JSON.parse(rawData);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        parsedData = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      parsedData = {};
    }
  } else if (typeof rawData === 'object' && rawData !== null && !Array.isArray(rawData)) {
    parsedData = { ...(rawData as Record<string, unknown>) };
  }

  for (const key of [
    'grid',
    'hasWin',
    'winningPrize',
    'uniqueSalt',
    'generatedAt',
    'resultado',
    'seed',
  ]) {
    delete parsedData[key];
  }

  return {
    ...participation,
    dadosParticipacao: JSON.stringify(parsedData),
    dadosVerificacao: null,
    seedRaspe: null,
    resultadoRaspe: null,
    ganhador: false,
    premioEntregue: false,
    grid: null,
    hasWin: false,
    winningPrize: null,
  } as T;
}
