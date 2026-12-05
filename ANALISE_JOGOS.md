# Análise dos Jogos — Aldeias_Games

> **Data original:** 2026-07-16  
> **Actualização:** 2026-12-05 — rentabilidade backend, módulo partilhado `@/lib/rentabilidade`  
> **Objetivo:** Avaliar a lógica, mecânicas, integridade e consistência dos 4 jogos disponíveis.

---

## Resumo dos 4 Jogos

| Jogo | Tipo | Preço Base | Mecânica Principal | Premiação |
|------|------|------------|-------------------|-----------|
| **Euromilhões** | Números 1-50 | Configurável | Escolha 1-50 números, sorteio por grelha | Prémio definido por grelha |
| **Poio da Vaca** | Grade X×Y | Configurável (por quadrado) | Escolha quadrados, vaca "defeca" no vencedor | Vaca / valor dinheiro |
| **Raspadinha Premium** | 3×3 grid (9 slots) | Configurável | Raspar para revelar, 3 iguais = prémio | Por % configurável (provably fair) |
| **Rifa** | Números sequenciais | Configurável | Escolha números, sorteio único | Prémio único (geralmente alto) |

---

## 1. Euromilhões (`/src/app/jogos/euromilhoes/page.tsx`)

### Lógica do Jogo
- **Grid fixo:** 50 números (1–50)
- **Seleção:** 1 a 50 números por participação (limite `MAX_NUMEROS = 50`)
- **Grelhas:** Cada jogo pode ter múltiplas grelhas (sequenciais), cada uma com:
  - `estado`: "aberta" / "fechada" / "sorteada"
  - `numerosOcupados`: JSON array dos números já vendidos
  - `sorteioData`, `bloqueioData`: datas calculadas (próxima sexta-feira + bloqueio antes)
  - `premioDescricao`, `premioValor`: prémio dessa grelha específica

### Pontos Fortes
✅ Isolamento por grelha  
✅ Protecção de race condition (frontend + transaction)  
✅ Multi-pagamento com regras por role  

### Riscos / Observações
⚠️ Hardcoded 50 números no frontend  
⚠️ Grelha "aberta" única assumida  
⚠️ Sorteio oficial externo (API) — validação de data, não segunda fonte independente  

---

## 2. Poio da Vaca (`/src/app/jogos/poio-da-vaca/page.tsx`)

### Lógica do Jogo
- **Campo configurável:** Dimensões X×Y (padrão 10×10)
- **Vencedor:** processo físico/local ("vaca no campo") ou commit/reveal quando `modoSorteio = app`

### Rentabilidade
- **UI:** mostra análise para admins
- **Backend (actualizado):** `POST /api/jogos` usa `@/lib/rentabilidade` e **bloqueia** criação se margem &lt; 50% para `poio_da_vaca` e `raspadinha`

```typescript
// src/lib/rentabilidade.ts + src/app/api/jogos/route.ts
if (incumpreLucroMinimo(data.tipo, rentabilidade)) {
  return NextResponse.json(
    { error: 'Jogo não cumpre requisito mínimo de 50% de lucro. Ajuste os valores.' },
    { status: 400 },
  );
}
```

### Riscos / Observações
⚠️ Sorteio físico continua dependente de processo externo  
⚠️ `valorMercadoVaca` vs `valorCompraVaca` — assimetria de informação  
⚠️ `custoQuadrado` vs `preco` — unificação pendente (P1-5 no DEV_ROADMAP)  

---

## 3. Raspadinha Premium

### Pontos Fortes
✅ Provably fair (seed + salt + hash na compra)  
✅ Pool sem reposição no stock  
✅ Gate de 50% de margem no backend  

### Riscos / Observações
⚠️ Grid 9 slots hardcoded  
⚠️ Cleanup de canvas refs  

---

## 4. Rifa

### Pontos Fortes
✅ Intervalo e blocos flexíveis  
✅ Validação de intervalo ≥ stock no backend  

### Riscos / Observações
⚠️ QR de confirmação ainda placeholder  
⚠️ Rifa/tombola **não** estão no gate de 50% de margem (só raspadinha e poio)  
⚠️ `stockAtual` vs números ocupados — risco de divergência  

---

## Análise de Integridade & Segurança

### ✅ Pontos positivos
1. Transações atómicas e protecção de race conditions
2. Isolamento multi-tenant nas fronteiras HTTP
3. Provably fair na raspadinha; commit/reveal em rifa/poio (modo app)
4. **Validação de lucro mínimo no backend** para raspadinha e poio (`@/lib/rentabilidade`)
5. Auditoria de escritas de jogo

### ⚠️ Riscos em aberto (ver DEV_ROADMAP)
| Risco | Severidade | Estado |
|-------|------------|--------|
| Compromisso de sorteio só no fecho (não pré-venda) | Média–Alta | P1-3 |
| Float em valores monetários | Alta | P1-1 |
| `preco` / `custoQuadrado` inconsistentes | Média | P1-5 |
| QR fake na rifa | Baixa | P2-2 |
| Notificações só client-side | Média | P2-1 |
| Hardcoded limites (50, 9, 20) | Baixa | P2 |

---

## Recomendações actualizadas

### Feito
1. ~~Validação de rentabilidade no backend para Poio~~ — implementado + módulo partilhado
2. Testes unitários alinhados com a fórmula real de lucro líquido

### Prioridade alta (restante)
1. Compromisso de seed **antes** da primeira venda (P1-3)
2. Unificar `preco` / `custoQuadrado` (P1-5)
3. Migração monetária Float → cêntimos (P1-1)

### Prioridade média
4. QR real na rifa  
5. Notificações server-side  
6. Gate de margem opcional para rifa/tombola (política de produto)  

---

## Conclusão

A validação de rentabilidade no backend para **raspadinha e poio da vaca** está activa e partilhada via `@/lib/rentabilidade`. A análise de Julho de 2026 que afirmava o contrário está **obsoleta** neste ponto.

Os próximos focos de integridade dos jogos são: compromisso pré-venda, unificação de preço/stock e precisão monetária. Detalhe operacional em `DEV_ROADMAP.md`.
