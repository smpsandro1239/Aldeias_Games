// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";
import { buildPreSaleCommit, persistPreSaleCommit } from "@/lib/sorteio-commit";

// Utilizador controlado pelo teste — substitui getFullUserFromRequest/verifyToken
const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
  verifyToken: async () =>
    mocks.user
      ? {
          userId: mocks.user.id,
          role: mocks.user.role,
          aldeiaId: mocks.user.aldeiaId ?? null,
        }
      : null,
}));

describe("Real DB: Segurança de pagamentos (apostas + participações)", () => {
  let prisma: any;
  let apostaPOST: any;
  let participacaoPOST: any;
  let vendedor: any;
  let jogador: any;
  let jogoId: string;

  const req = (body: unknown) =>
    ({ json: async () => body, headers: new Headers({ "Idempotency-Key": `test-${globalThis.crypto.randomUUID()}` }), url: "http://test" }) as any;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();

    const apostas = await import("@/app/api/apostas/route");
    const participacoes = await import("@/app/api/participacoes/route");
    apostaPOST = apostas.POST;
    participacaoPOST = participacoes.POST;

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Seg",
        slug: "aldeia-seg",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "seg@aldeia.pt",
        morada: "Rua Seg, 1",
      },
    });

    // RBAC: role VENDEDOR com EXECUTE_VENDA
    const permVenda = await prisma.permission.create({
      data: { key: "EXECUTE_VENDA", description: "Executar venda" },
    });
    const roleVendedor = await prisma.role.create({
      data: { name: "COLABORADOR", description: "Colaborador (venda)" },
    });
    await prisma.rolePermission.create({
      data: { roleId: roleVendedor.id, permissionId: permVenda.id },
    });

    vendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Seg",
        email: "vseg@teste.pt",
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 0,
      },
    });
    await prisma.userGlobalRole.create({
      data: { userId: vendedor.id, roleId: roleVendedor.id },
    });

    jogador = await prisma.user.create({
      data: {
        nome: "Jogador Seg",
        email: "jseg@teste.pt",
        password: "$2b$10$fakehash",
        role: "user",
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 5000,
      },
    });

    const evento = await prisma.evento.create({
      data: {
        nome: "Evento Seg",
        slug: "evento-seg",
        aldeiaId: aldeia.id,
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86400000),
      },
    });

    const jogo = await prisma.jogo.create({
      data: {
        nome: "Poio Seg",
        tipo: "poio_da_vaca",
        precoCents: 500,
        custoQuadradoCents: 500,
        stockInicial: 100,
        stockAtual: 100,
        estado: "aberto",
        eventoId: evento.id,
        configuracao: "{}",
      },
    });
    jogoId = jogo.id;
    const commit = buildPreSaleCommit(jogo.id);
    await prisma.$transaction(async (tx: any) => {
      await persistPreSaleCommit(tx, {
        jogoId: jogo.id,
        userId: null,
        aldeiaId: aldeia.id,
        jogoNome: jogo.nome,
        commit,
      });
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    teardownTestDatabase();
  });

  const apostaBody = (overrides: Record<string, unknown> = {}) => ({
    jogoId,
    numeros: [1, 2],
    jogador: { nome: "Cliente Teste", telefone: "912345678" },
    pago: false,
    usarSaldo: false,
    ...overrides,
  });

  describe("POST /api/apostas — regras de autenticação e vendedor", () => {
    it("deve recusar aposta sem sessão (401)", async () => {
      mocks.user = null;
      const res = await apostaPOST(req(apostaBody({ pago: true })));
      expect(res.status).toBe(401);
    });

    it("deve recusar pagamento em dinheiro para utilizador normal (403)", async () => {
      mocks.user = jogador;
      const res = await apostaPOST(req(apostaBody({ pago: true })));
      expect(res.status).toBe(403);
    });

    it("deve recusar venda em dinheiro com vendedorId falsificado do body (403)", async () => {
      mocks.user = jogador;
      const res = await apostaPOST(req(apostaBody({ pago: true, vendedorId: vendedor.id })));
      expect(res.status).toBe(403);
    });

    it("deve aceitar venda em dinheiro de vendedor e associar vendedorId do user (201)", async () => {
      mocks.user = vendedor;
      const res = await apostaPOST(req(apostaBody({ pago: true, vendedorId: "spoofed-id" })));
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.data.vendedorId).toBe(vendedor.id);
      expect(data.data.pago).toBe(true);
    });

    it("deve debitar saldo dentro da transação para pagamento com saldo (201)", async () => {
      mocks.user = jogador;
      const saldoAntesCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      const res = await apostaPOST(req(apostaBody({ numeros: [3, 6], usarSaldo: true })));
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.data.pago).toBe(true);
      expect(data.data.vendedorId).toBe(jogador.id);

      const atualizado = await prisma.user.findUnique({ where: { id: jogador.id } });
      // 2 números × 500¢ = 1000¢ de custo; cashback 5% = 50¢ — saldo nunca negativo
      expect(atualizado.saldoCents).toBe(saldoAntesCents - 1000 + 50);
    });

    it("deve rejeitar preço inválido/ausente antes de debitar saldo", async () => {
      mocks.user = jogador;
      const saldoAntesCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      const apostasAntes = await prisma.aposta.count({ where: { jogoId } });
      await prisma.jogo.update({
        where: { id: jogoId },
        data: { precoCents: 0, custoQuadradoCents: null },
      });

      const res = await apostaPOST(req(apostaBody({ numeros: [7, 8], usarSaldo: true })));

      expect(res.status).toBe(400);
      expect(await prisma.aposta.count({ where: { jogoId } })).toBe(apostasAntes);
      expect((await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents).toBe(saldoAntesCents);

      await prisma.jogo.update({
        where: { id: jogoId },
        data: { precoCents: 500, custoQuadradoCents: 500 },
      });
    });

    it("deve rejeitar saldo negativo antes de criar aposta (409)", async () => {
      mocks.user = jogador;
      const saldoOriginalCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      const apostasAntes = await prisma.aposta.count({ where: { jogoId } });
      await prisma.user.update({ where: { id: jogador.id }, data: { saldoCents: -100 } });
      mocks.user = await prisma.user.findUnique({ where: { id: jogador.id } });

      const res = await apostaPOST(req(apostaBody({ numeros: [9, 10], usarSaldo: true })));

      expect(res.status).toBe(409);
      expect(await prisma.aposta.count({ where: { jogoId } })).toBe(apostasAntes);
      expect((await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents).toBe(-100);

      await prisma.user.update({ where: { id: jogador.id }, data: { saldoCents: saldoOriginalCents } });
    });

    it("deve devolver 400 sem saldo e não ir a negativo", async () => {
      await prisma.user.update({ where: { id: jogador.id }, data: { saldoCents: 300 } });
      mocks.user = jogador;
      const res = await apostaPOST(req(apostaBody({ numeros: [4, 5], usarSaldo: true })));
      expect(res.status).toBe(400);

      const atualizado = await prisma.user.findUnique({ where: { id: jogador.id } });
      expect(atualizado.saldoCents).toBe(300);
    });

    it("deve recusar números ocupados (409) sem cobrar saldo", async () => {
      await prisma.user.update({ where: { id: jogador.id }, data: { saldoCents: 5000 } });
      mocks.user = jogador;
      const primeiro = await apostaPOST(req(apostaBody({ numeros: [7, 8], usarSaldo: true })));
      expect(primeiro.status).toBe(201);

      const saldoAposPrimeiroCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      const segundo = await apostaPOST(req(apostaBody({ numeros: [7, 8], usarSaldo: true })));
      expect(segundo.status).toBe(409);

      const saldoFinalCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      expect(saldoFinalCents).toBe(saldoAposPrimeiroCents); // sem débito extra
    });
  });

  describe("POST /api/participacoes — regras de pagamento", () => {
    const participacaoBody = (overrides: Record<string, unknown> = {}) => ({
      jogoId,
      quantidade: 1,
      dadosParticipacao: { coordenadas: [{ x: 0, y: 0 }] },
      metodoPagamento: "dinheiro",
      dadosCliente: { nome: "Cliente Teste", telefone: "912345678" },
      ...overrides,
    });

    it("deve recusar pagamento em dinheiro para convidado (403)", async () => {
      mocks.user = null;
      const res = await participacaoPOST(req(participacaoBody()));
      expect(res.status).toBe(403);
    });

    it("deve recusar pagamento em dinheiro para utilizador normal (403)", async () => {
      mocks.user = jogador;
      const res = await participacaoPOST(req(participacaoBody()));
      expect(res.status).toBe(403);
    });

    it("recusa venda num jogo app sem compromisso pré-venda e não altera stock nem participações", async () => {
      const evento = await prisma.evento.findFirstOrThrow();
      const jogoSemCommit = await prisma.jogo.create({
        data: {
          nome: "Poio sem compromisso",
          tipo: "poio_da_vaca",
          precoCents: 500,
          custoQuadradoCents: 500,
          stockInicial: 10,
          stockAtual: 10,
          estado: "aberto",
          eventoId: evento.id,
          aldeiaId: evento.aldeiaId,
          configuracao: "{}",
          modoSorteio: "app",
        },
      });
      mocks.user = vendedor;
      const response = await participacaoPOST(
        req(participacaoBody({ jogoId: jogoSemCommit.id })),
      );
      expect(response.status).toBe(409);
      const body = await response.json();
      expect(body.code).toBe("PRE_COMMIT_REQUIRED");

      const [jogoDepois, participacoes] = await Promise.all([
        prisma.jogo.findUnique({ where: { id: jogoSemCommit.id } }),
        prisma.participacao.count({ where: { jogoId: jogoSemCommit.id } }),
      ]);
      expect(jogoDepois.stockAtual).toBe(10);
      expect(jogoDepois.totalParticipacoes).toBe(0);
      expect(participacoes).toBe(0);
    });

    it("deve aceitar pagamento em dinheiro para vendedor e creditar a caixa (201)", async () => {
      mocks.user = vendedor;
      const res = await participacaoPOST(
        req(participacaoBody({ dadosParticipacao: { coordenadas: [{ x: 1, y: 1 }] } }))
      );
      expect(res.status).toBe(201);

      const cashbox = await prisma.vendedorCashbox.findUnique({
        where: { userId: vendedor.id },
      });
      expect(cashbox.saldoCents).toBe(500);
    });

    it("deve aceitar pagamento com saldo para utilizador autenticado (201)", async () => {
      mocks.user = jogador;
      const saldoAntesCents = (await prisma.user.findUnique({ where: { id: jogador.id } })).saldoCents;
      const res = await participacaoPOST(
        req(
          participacaoBody({
            metodoPagamento: "saldo",
            dadosParticipacao: { coordenadas: [{ x: 2, y: 2 }] },
          })
        )
      );
      expect(res.status).toBe(201);

      const atualizado = await prisma.user.findUnique({ where: { id: jogador.id } });
      // Venda externa (com dadosCliente): sem cashback
      expect(atualizado.saldoCents).toBe(saldoAntesCents - 500);
    });

    it("deve devolver 400 sem saldo suficiente e manter saldo intocado", async () => {
      await prisma.user.update({ where: { id: jogador.id }, data: { saldoCents: 200 } });
      mocks.user = jogador;
      const res = await participacaoPOST(
        req(
          participacaoBody({
            metodoPagamento: "saldo",
            dadosParticipacao: { coordenadas: [{ x: 3, y: 3 }] },
          })
        )
      );
      expect(res.status).toBe(400);

      const atualizado = await prisma.user.findUnique({ where: { id: jogador.id } });
      expect(atualizado.saldoCents).toBe(200);
    });
  });
});
