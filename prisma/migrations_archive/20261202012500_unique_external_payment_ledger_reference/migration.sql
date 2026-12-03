-- Um pagamento Stripe/MB WAY deve originar exactamente um movimento
-- pagamento_jogo. As referências históricas (jogoId) não são afectadas.
CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_pagamento_externo_referencia_unique"
ON "transacoes" ("referencia")
WHERE "tipo" = 'pagamento_jogo'
  AND ("referencia" LIKE 'STRIPE:%' OR "referencia" LIKE 'MBWAY:%');
