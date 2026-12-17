import Stripe from 'stripe';
import { hasExactCents } from '@/lib/money';

// Constants
const STRIPE_CURRENCY = 'eur';
const STRIPE_API_VERSION: Stripe.LatestApiVersion = '2025-02-24.acacia';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;

let stripeInstance: Stripe | null = null;

function getStripe(): Stripe {
  if (!stripeInstance) {
    if (!STRIPE_SECRET_KEY && process.env.NODE_ENV === 'production') {
      throw new Error('STRIPE_SECRET_KEY é obrigatório em produção');
    }
    stripeInstance = new Stripe(STRIPE_SECRET_KEY || 'sk_test_placeholder', {
      apiVersion: STRIPE_API_VERSION,
      typescript: true,
    });
  }
  return stripeInstance;
}

export const stripe = {
  get instance() {
    return getStripe();
  }
};

/**
 * Criar sessão de checkout
 */
export async function createCheckoutSession(
  params: {
    valorCents: number;
    descricao: string;
    metadata?: Record<string, string>;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey?: string;
    stripeAccount?: string;
  }
) {
  if (!params.descricao || params.descricao.trim().length === 0) {
    throw new Error('Descrição é obrigatória para a sessão de checkout');
  }
  if (!Number.isFinite(params.valorCents) || params.valorCents <= 0 || !hasExactCents(params.valorCents)) {
    throw new Error('Valor deve ser um montante positivo e válido em cêntimos');
  }
  const amountCents = params.valorCents;
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new Error('Valor deve ser um montante positivo e válido em cêntimos');
  }

  const session = await stripe.instance.checkout.sessions.create({
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: STRIPE_CURRENCY,
          product_data: {
            name: params.descricao.trim(),
          },
          unit_amount: amountCents, // Montante inteiro em cêntimos
        },
        quantity: 1,
      },
    ],
    mode: 'payment',
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    metadata: params.metadata,
  }, {
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    ...(params.stripeAccount ? { stripeAccount: params.stripeAccount } : {}),
  });

  return session;
}

/**
 * Criar intent de pagamento (para pagamentos customizados)
 */
export async function createPaymentIntent(
  params: {
    valorCents: number;
    descricao: string;
    metadata?: Record<string, string>;
  }
) {
  if (!params.descricao || params.descricao.trim().length === 0) {
    throw new Error('Descrição é obrigatória para o payment intent');
  }
  if (!Number.isFinite(params.valorCents) || params.valorCents <= 0 || !hasExactCents(params.valorCents)) {
    throw new Error('Valor deve ser um montante positivo e válido em cêntimos');
  }

  const paymentIntent = await stripe.instance.paymentIntents.create({
    amount: params.valorCents,
    currency: STRIPE_CURRENCY,
    description: params.descricao.trim(),
    metadata: params.metadata,
    automatic_payment_methods: {
      enabled: true,
    },
  });

  return paymentIntent;
}

/**
 * Verificar webhook signature
 */
export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string,
  secret: string
): Stripe.Event {
  return stripe.instance.webhooks.constructEvent(payload, signature, secret);
}

/**
 * Obter sessão de checkout
 */
export async function getCheckoutSession(sessionId: string) {
  return stripe.instance.checkout.sessions.retrieve(sessionId);
}

/**
 * Criar cliente Stripe
 */
export async function createCustomer(
  params: {
    email: string;
    name: string;
    phone?: string;
  }
) {
  return stripe.instance.customers.create(params);
}

/**
 * Criar subscrição
 */
export async function createSubscription(
  params: {
    customerId: string;
    priceId: string;
    metadata?: Record<string, string>;
  }
) {
  return stripe.instance.subscriptions.create({
    customer: params.customerId,
    items: [{ price: params.priceId }],
    metadata: params.metadata,
  });
}

/**
 * Cancelar subscrição
 */
export async function cancelSubscription(subscriptionId: string) {
  return stripe.instance.subscriptions.cancel(subscriptionId);
}
