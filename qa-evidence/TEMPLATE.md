# Template — Evidência QA

Campos obrigatórios para todo caso de QA. Cada caso DEVE preencher todos os 15 campos. Nunca declarar PASS sem evidência.

## 1. Identificação

- ID: `<AG-QA-XXX>`
- Título: `<descrição curta do caso>`
- Data: `<YYYY-MM-DD>`
- Executor: `<identificador do executor>`
- SHA da aplicação: `<git rev-parse HEAD>`

## 2. Objetivo

`<o que se pretende validar>`

## 3. Pré-condições

`<ambiente, dados, estado do sistema>`

## 4. Utilizador e permissões

- Utilizador: `<email do utilizador de teste>`
- Role: `<role do utilizador>`
- Tenant: `<aldeia do utilizador>`

## 5. Ambiente

- URL: `<http://localhost:3000 ou URL de produção>`
- Browser: `<nome/versão ou ferramenta de API>`
- Viewport: `<desktop/mobile/tamanho>`

## 6. Procedimento

1. `<passo>`
2. `<passo>`

## 7. Resultado esperado

`<descrição do resultado esperado>`

## 8. Resultado efetivo

`<descrição do resultado observado>`

## 9. Código HTTP

- Endpoint: `<GET/POST/PUT/DELETE ...>`
- Status: `<código HTTP>`

## 10. Evidência visual

- Screenshot: `<caminho/URL da captura>`
- Descrição: `<o que mostra a captura>`

## 11. Logs de consola

`<resumo ou referência aos logs de consola>`

## 12. Logs de rede

`<resumo ou referência aos logs de rede (HAR/request-response)>`

## 13. Data e hora

- `<timestamp UTC do momento da execução>`

## 14. Resultado final

- [ ] PASS
- [ ] FAIL
- [ ] BLOCKED
- [ ] SKIP-Legítimo

## 15. Notas

`<observações, limitações, rastreabilidade>`
