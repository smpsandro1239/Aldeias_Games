// Serviço de resultados oficiais do Euromilhões.
// A fronteira injectable mantém o contrato usado pelo handler e o fornecedor HTTP como default.

export type ResultadoPrimeiroNumero = {
  numero: number | null;
  fonte: "api";
  data: string | null;
};

export interface EuromilhoesResultProvider {
  getLatestFirstNumber(): Promise<ResultadoPrimeiroNumero>;
}

type Resultado = {
  numeros: number[];
  data: string;
};

const APIs = [
  "https://euromillions-api.vercel.app/api/euromillions/latest",
  "https://api.fugete.com/euromillions/latest",
];

async function fetchResultado(apiUrl: string): Promise<Resultado | null> {
  try {
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();

    // Adapta diferentes formatos de resposta.
    const numbers: number[] =
      data.numeros ??
      data.numbers ??
      data.numerosSorteados ??
      data.results?.numbers ??
      data.draw?.numbers ??
      [];

    const drawDate: string =
      data.dataSorteio ??
      data.drawDate ??
      data.date ??
      data.data ??
      "";

    if (!Array.isArray(numbers) || numbers.length === 0) return null;
    return { numeros: numbers.map(Number), data: drawDate };
  } catch {
    return null;
  }
}

class HttpEuromilhoesResultProvider implements EuromilhoesResultProvider {
  async getLatestFirstNumber(): Promise<ResultadoPrimeiroNumero> {
    for (const url of APIs) {
      const result = await fetchResultado(url);
      const numero = result?.numeros[0];
      if (
        result &&
        typeof result.data === "string" &&
        result.data.trim().length > 0 &&
        Number.isInteger(numero) &&
        numero! >= 1 &&
        numero! <= 50
      ) {
        return { numero: numero!, fonte: "api", data: result.data };
      }
    }

    // Sem data oficial válida não existe fallback manual silencioso.
    return { numero: null, fonte: "api", data: null };
  }
}

const defaultProvider: EuromilhoesResultProvider = new HttpEuromilhoesResultProvider();
let activeProvider: EuromilhoesResultProvider = defaultProvider;

/** Substitui o fornecedor activo; destinado a testes determinísticos e adapters controlados. */
export function setEuromilhoesProvider(provider: EuromilhoesResultProvider): void {
  activeProvider = provider;
}

/** Repõe o fornecedor HTTP oficial usado por omissão em runtime. */
export function resetEuromilhoesProvider(): void {
  activeProvider = defaultProvider;
}

/** Mantém a assinatura pública existente; o handler continua responsável por validar a data agendada. */
export async function getLatestFirstNumber(): Promise<ResultadoPrimeiroNumero> {
  return activeProvider.getLatestFirstNumber();
}
