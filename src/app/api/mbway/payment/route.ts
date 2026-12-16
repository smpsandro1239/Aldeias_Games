import { NextResponse } from 'next/server';

// Endpoint legado sem associação persistente a uma participação ou
// carregamento. Iniciar cobranças por esta rota criava operações externas
// que o webhook não conseguia reconciliar com segurança.
export async function POST() {
  return NextResponse.json(
    {
      error: 'Endpoint descontinuado. Utilize /api/pagamentos/mbway com uma operação interna previamente criada.',
      code: 'MBWAY_ENDPOINT_DEPRECATED',
    },
    { status: 410 }
  );
}
