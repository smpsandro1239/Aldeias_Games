import { NextRequest, NextResponse } from 'next/server';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';

// Fail-closed: o modelo actual de movimentos não permite estornar atomicamente
// carteira/cashback, caixa do vendedor, cofre, totais e stock. Não iniciar um
// reembolso Stripe enquanto esses movimentos compensatórios não forem
// implementados e reconciliáveis por uma chave idempotente.
export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    return NextResponse.json(
      {
        error: 'Reembolsos temporariamente suspensos para proteger a integridade financeira.',
        code: 'REFUNDS_TEMPORARILY_DISABLED',
        detail: 'O fluxo será reactivado quando os movimentos compensatórios de carteira, cashback, caixa, cofre, stock e receita forem atómicos e idempotentes.',
      },
      { status: 409 }
    );
  } catch (error) {
    console.error('Erro ao validar pedido de reembolso:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
