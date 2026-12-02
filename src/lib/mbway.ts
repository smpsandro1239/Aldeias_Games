/**
 * Integração MBWay - Sistema de Pagamentos Real
 * 
 * Esta implementação suporta integração real com a API MBWay.
 * Para ambiente de teste, define MBWAY_SANDBOX=true no .env
 */

import axios, { AxiosInstance } from 'axios';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Constants
const MBWAY_TIMEOUT = 30000;
const MBWAY_PHONE_REGEX = /^\+3519\d{8}$/;
const MBWAY_REFERENCE_PREFIX = 'AG';
const MBWAY_DESCRIPTION_MAX_LENGTH = 50;

// Configurações MBWay
const MBWAY_API_URL = process.env.MBWAY_API_URL?.trim() || '';
const MBWAY_API_KEY = process.env.MBWAY_API_KEY || '';
const MBWAY_ENTITY_PHONE = process.env.MBWAY_ENTITY_PHONE || '';
const MBWAY_ENTITY_CODE = process.env.MBWAY_ENTITY_CODE || '';
const MBWAY_SANDBOX = process.env.MBWAY_SANDBOX === 'true';

// Cliente Axios configurado
let mbwayClient: AxiosInstance | null = null;

function hasSecureMbwayApiUrl(): boolean {
  if (!MBWAY_API_URL) return false;
  try {
    const url = new URL(MBWAY_API_URL);
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash;
  } catch {
    return false;
  }
}

function assertMbwayApiConfigured(): void {
  if (!hasSecureMbwayApiUrl() || !MBWAY_API_KEY || !MBWAY_ENTITY_CODE) {
    throw new Error('Configuração do fornecedor MB WAY incompleta ou insegura. Defina um MBWAY_API_URL HTTPS, sem credenciais/query string, e as credenciais do adquirente contratado.');
  }
}

function getMbwayClient(): AxiosInstance {
  assertMbwayApiConfigured();
  if (!mbwayClient) {
    mbwayClient = axios.create({
      baseURL: MBWAY_API_URL,
      headers: {
        'Authorization': `Bearer ${MBWAY_API_KEY}`,
        'Content-Type': 'application/json',
        'X-Entity-Code': MBWAY_ENTITY_CODE,
      },
      timeout: MBWAY_TIMEOUT,
    });
  }
  return mbwayClient;
}

// Interface para resposta MBWay
interface MbwayResponse {
  success: boolean;
  transactionId?: string;
  reference?: string;
  status?: 'pending' | 'completed' | 'failed' | 'cancelled';
  message?: string;
  errorCode?: string;
}

// Interface para pedido de pagamento
interface MbwayPaymentRequest {
  phoneNumber: string;
  amount: number;
  description: string;
  reference: string;
  callbackUrl?: string;
}

// Interface para estado do pagamento
interface MbwayPaymentStatus {
  transactionId: string;
  status: 'pending' | 'completed' | 'failed' | 'cancelled';
  amount: number;
  phoneNumber: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Normalizar número de telefone para formato MBWay
 * Converte +3519XXXXXXXX ou 9XXXXXXXX para formato internacional
 */
export function normalizePhoneNumber(phone: string): string {
  // Remover espaços e caracteres especiais
  let normalized = phone.replace(/[\s\-\.]/g, '');
  
  // Se começar com 9, adicionar +351
  if (normalized.startsWith('9')) {
    normalized = '+351' + normalized;
  }
  
  // Validar formato
  if (!MBWAY_PHONE_REGEX.test(normalized)) {
    throw new Error('Número de telefone inválido para MBWay. Formato esperado: +3519XXXXXXXX ou 9XXXXXXXX');
  }
  
  return normalized;
}

/**
 * Gerar referência única para transação
 */
export function generateMbwayReference(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  // A referência pode ser enviada ao fornecedor e aparecer em callbacks.
  // Usar CSPRNG: Math.random não é adequado para identificadores financeiros.
  const random = randomBytes(6).toString("hex").toUpperCase();
  return `${MBWAY_REFERENCE_PREFIX}${timestamp}${random}`;
}

/**
 * Iniciar pagamento MBWay
 * Envia notificação push para o telemóvel do cliente
 */
export async function initiatePayment(
  phoneNumber: string,
  amount: number,
  description: string,
  callbackUrl?: string,
  referenceOverride?: string
): Promise<MbwayResponse> {
  // Modo sandbox - simular sucesso
  if (MBWAY_SANDBOX) {
    console.log('[MBWay Sandbox] Simulando pagamento:', {
      phoneNumber,
      amount,
      description,
    });
    
    // Simular delay de rede
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    return {
      success: true,
      transactionId: `sandbox_${Date.now()}`,
      reference: referenceOverride || generateMbwayReference(),
      status: 'pending',
      message: 'Pagamento MBWay iniciado (modo sandbox)',
    };
  }

  // Verificar configurações
  assertMbwayApiConfigured();

  try {
    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const reference = referenceOverride || generateMbwayReference();
    
    const request: MbwayPaymentRequest = {
      phoneNumber: normalizedPhone,
      amount,
      description: description.slice(0, MBWAY_DESCRIPTION_MAX_LENGTH),
      reference,
      callbackUrl,
    };

    const response = await getMbwayClient().post<MbwayResponse>('/payments', request);
    
    return {
      success: true,
      transactionId: response.data.transactionId,
      reference: response.data.reference,
      status: 'pending',
      message: 'Pagamento MBWay iniciado com sucesso',
    };
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const errorData = error.response?.data as { message?: string; errorCode?: string };
      console.error('Erro MBWay:', errorData);
      
      return {
        success: false,
        status: 'failed',
        message: errorData?.message || 'Erro ao iniciar pagamento MBWay',
        errorCode: errorData?.errorCode,
      };
    }
    
    throw error;
  }
}

/**
 * Verificar estado de um pagamento MBWay
 */
export async function checkPaymentStatus(transactionId: string): Promise<MbwayPaymentStatus | null> {
  // Modo sandbox
  if (MBWAY_SANDBOX) {
    console.log('[MBWay Sandbox] Verificando estado:', transactionId);
    
    // Simular pagamento completo após alguns segundos
    const sandboxTime = parseInt(transactionId.split('_')[1] || '0');
    const elapsed = Date.now() - sandboxTime;
    
    // Após 5 segundos, considerar pago
    const status: 'pending' | 'completed' = elapsed > 5000 ? 'completed' : 'pending';
    
    return {
      transactionId,
      status,
      amount: 0,
      phoneNumber: '',
      createdAt: new Date(sandboxTime),
      updatedAt: new Date(),
    };
  }

  try {
    const response = await getMbwayClient().get<MbwayPaymentStatus>(`/payments/${transactionId}`);
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Cancelar pagamento MBWay pendente
 */
export async function cancelPayment(transactionId: string): Promise<boolean> {
  // Modo sandbox
  if (MBWAY_SANDBOX) {
    console.log('[MBWay Sandbox] Cancelando pagamento:', transactionId);
    return true;
  }

  try {
    await getMbwayClient().post(`/payments/${transactionId}/cancel`);
    return true;
  } catch (error) {
    console.error('Erro ao cancelar pagamento MBWay:', error);
    return false;
  }
}

/**
 * Reembolsar pagamento MBWay
 */
export async function refundPayment(
  transactionId: string,
  amount?: number
): Promise<MbwayResponse> {
  // Modo sandbox
  if (MBWAY_SANDBOX) {
    console.log('[MBWay Sandbox] Reembolsando pagamento:', { transactionId, amount });
    return {
      success: true,
      transactionId: `refund_${Date.now()}`,
      message: 'Pagamento reembolsado (modo sandbox)',
    };
  }

  try {
    const response = await getMbwayClient().post<MbwayResponse>(`/payments/${transactionId}/refund`, {
      amount, // Se não especificado, reembolsa valor total
    });
    
    return {
      success: true,
      transactionId: response.data.transactionId,
      message: 'Pagamento reembolsado com sucesso',
    };
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const errorData = error.response?.data as { message?: string };
      return {
        success: false,
        message: errorData?.message || 'Erro ao reembolsar pagamento',
      };
    }
    throw error;
  }
}

/**
 * Validar callback de webhook MBWay
 * Verifica a assinatura do webhook com HMAC-SHA256
 */
export function validateWebhookSignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  if (!signature || !secret) {
    return false;
  }

  try {
    const expectedSignature = createHmac('sha256', secret)
      .update(payload)
      .digest();
    const receivedSignature = Buffer.from(signature, 'hex');

    // timingSafeEqual lança exceção quando os comprimentos diferem.
    // Validar o tamanho primeiro mantém a comparação segura e previsível.
    if (receivedSignature.length !== expectedSignature.length) {
      return false;
    }

    return timingSafeEqual(receivedSignature, expectedSignature);
  } catch {
    return false;
  }
}

/**
 * Validar e normalizar o payload recebido do webhook MBWay.
 * Callbacks failed/cancelled também são válidos; o estado de pagamento é
 * tratado pelo endpoint e nunca deve ser confundido com a validade do payload.
 */
export function processWebhookCallback(payload: {
  transactionId: string;
  reference: string;
  status: 'completed' | 'failed' | 'cancelled';
  amount?: number;
  phoneNumber: string;
  timestamp: string;
}): {
  transactionId: string;
  reference: string;
  status: 'completed' | 'failed' | 'cancelled';
  success: boolean;
} {
  const validStatus =
    payload?.status === 'completed' ||
    payload?.status === 'failed' ||
    payload?.status === 'cancelled';
  const validAmount =
    payload?.status !== 'completed' ||
    (typeof payload?.amount === 'number' &&
      Number.isFinite(payload.amount) &&
      payload.amount > 0);
  const validPayload =
    typeof payload?.transactionId === 'string' &&
    payload.transactionId.trim().length > 0 &&
    typeof payload?.reference === 'string' &&
    payload.reference.trim().length > 0 &&
    validStatus &&
    validAmount;

  if (process.env.NODE_ENV !== 'production') {
    console.log('[MBWay] Webhook recebido');
  }

  return {
    transactionId: typeof payload?.transactionId === 'string' ? payload.transactionId : '',
    reference: typeof payload?.reference === 'string' ? payload.reference : '',
    status: validStatus ? payload.status : 'failed',
    success: validPayload,
  };
}

/**
 * Verificar se MBWay está configurado
 */
export function isMbwayConfigured(): boolean {
  if (MBWAY_SANDBOX) {
    return true;
  }
  return hasSecureMbwayApiUrl() && !!MBWAY_API_KEY && !!MBWAY_ENTITY_CODE && !!MBWAY_ENTITY_PHONE;
}

/**
 * Obter informações de configuração MBWay (para debug)
 */
export function getConfigInfo(): {
  configured: boolean;
  sandbox: boolean;
  apiUrl: string;
  entityPhone: string;
} {
  return {
    configured: isMbwayConfigured(),
    sandbox: MBWAY_SANDBOX,
    apiUrl: MBWAY_API_URL,
    entityPhone: MBWAY_ENTITY_PHONE,
  };
}
