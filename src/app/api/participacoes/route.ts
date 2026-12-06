import { NextRequest, NextResponse } from 'next/server';
import { randomUUID, createHash } from 'node:crypto';
import { sanitizeObject } from '@/lib/sanitization';
import { escapeHtml } from '@/lib/utils';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
// RESTORED_MARKER - full file will be pushed in follow-up if truncated
export async function GET() {
  return NextResponse.json({ error: 'RESTORING' }, { status: 503 });
}
export async function POST() {
  return NextResponse.json({ error: 'RESTORING' }, { status: 503 });
}
