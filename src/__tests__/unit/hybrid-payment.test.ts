import { describe, expect, it } from 'vitest';
import { resolveStripeAccountForAldeia } from '@/lib/hybrid-payment';

describe('hybrid payment mode', () => {
  it('rejects direct Stripe payments without a connected account', () => {
    expect(resolveStripeAccountForAldeia({
      tipoPagamento: 'DIRETO',
      stripeAccountId: null,
    })).toEqual({
      ok: false,
      status: 400,
      error: 'Pagamento directo não configurado para esta aldeia.',
    });
  });

  it('uses the connected account for configured direct mode', () => {
    expect(resolveStripeAccountForAldeia({
      tipoPagamento: 'DIRETO',
      stripeAccountId: 'acct_test123',
    })).toEqual({ ok: true, stripeAccount: 'acct_test123' });
  });

  it('keeps the global account for aggregator mode', () => {
    expect(resolveStripeAccountForAldeia({
      tipoPagamento: 'AGREGADOR',
      stripeAccountId: null,
    })).toEqual({ ok: true });
  });
});
