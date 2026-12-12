export type AldeiaPaymentConfiguration = {
  tipoPagamento: 'AGREGADOR' | 'DIRETO';
  stripeAccountId: string | null;
};

export type StripeAccountResolution =
  | { ok: true; stripeAccount?: string }
  | { ok: false; status: 400; error: string };

export function resolveStripeAccountForAldeia(
  aldeia: AldeiaPaymentConfiguration | null | undefined
): StripeAccountResolution {
  if (!aldeia || aldeia.tipoPagamento === 'AGREGADOR') return { ok: true };
  if (!aldeia.stripeAccountId) {
    return {
      ok: false,
      status: 400,
      error: 'Pagamento directo não configurado para esta aldeia.',
    };
  }
  return { ok: true, stripeAccount: aldeia.stripeAccountId };
}
