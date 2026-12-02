import { NextResponse } from 'next/server';

// Endpoint legado: aceitava valor e jogoId directamente do cliente e criava
// sessões sem validar o preço oficial nem garantir a reconciliação interna.
// O endpoint canónico é /api/pagamentos/stripe.
export async function POST() {
  return NextResponse.json(
    {
      error: 'Endpoint descontinuado. Utilize /api/pagamentos/stripe.',
      code: 'LEGACY_STRIPE_CHECKOUT_DISABLED',
    },
    { status: 410 }
  );
}
