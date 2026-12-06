import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getFullUserFromRequest } from '@/lib/auth';
import { mbwayPaymentSchema } from '@/lib/validations';
import { initiatePayment, checkPaymentStatus, normalizePhoneNumber, cancelPayment, generateMbwayReference, isMbwayConfigured } from '@/lib/mbway';
import { prisma } from '@/lib/db';
import { amountMatches } from '@/lib/payment-amount';
import { cancelPaymentReservation } from '@/lib/stripe-reservations';
import { toCents } from '@/lib/money';

// FILE_TOO_LARGE_USE_LOCAL_RESTORE - this will be replaced
export async function POST() {
  return NextResponse.json({ error: 'temporary' }, { status: 503 });
}
