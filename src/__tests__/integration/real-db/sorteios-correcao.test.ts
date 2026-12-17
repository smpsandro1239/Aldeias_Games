// @vitest-environment node
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";
import { computeCommitHash, computeFinalHash, hashClientSeed } from "@/lib/lottery-utils";
import { buildPreSaleCommit, persistPreSaleCommit, shouldPreCommitOnCreate } from "@/lib/sorteio-commit";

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

describe("Real DB: Sorteios — commit/reveal provably-fair, dryRun e notificações", () => {
  let prisma: any;
  let sorteiosPATCH: any;
  let sorteiosPOST: any;
  let testePOST: any;
  let verificarGET: any;
  let admin: any;
  let comprador: any;
  let rifaTesteId: string;
  let rifaLegacyId: string;
  let persistCommit: (jogo: any, clientSeedCommit?: string | null) => Promise<any>;
  let euroId: string;
  let tombolaId: string;

  const req = (body: unknown, url = "http://test") =>
    ({ json: async () => body, headers: new Headers(), url }) as any;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();

    const sorteios = await import("@/app/api/sorteios/route");
    const teste = await import("@/app/api/sorteios/teste/route");
    const verificar = await import("@/app/api/jogos/[id]/verificar-sorteio/route");
    sorteiosPATCH = sorteios.PATCH;
    sorteiosPOST = sorteios.POST;
    testePOST = teste.POST;
    verificarGET = verificar.GET;

    const permManage = await prisma.permission.create({
      data: { key: "MANAGE_ALDEIA", description: "Gerir aldeia" },
    });
    const roleAdmin = await prisma.role.create({
      data: { name: "ALDEIA_ADMIN", description: "Admin sorteios" },
    });
    await prisma.rolePermission.create({
      data: { roleId: roleAdmin.id, permissionId: permManage.id },
    });

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Sorteio",
        slug: "aldeia-sorteio",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "sorteio@aldeia.pt",
        morada: "Rua Sorteio, 1",
      },
    });

    admin = await prisma.user.create({
      data: {
        nome: "Admin Sorteio",
        email: "adminsorteio@teste.pt",
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 100000,
      },
    });
    await prisma.userGlobalRole.create({
      data: { userId: admin.id, roleId: roleAdmin.id },
    });

    comprador = await prisma.user.create({
      data: {
        nome: "Comprador Sorteio",
        email: "comprador@teste.pt",
        password: "$2b$10$fakehash",
        role: "user",
        saldoCents: 100000,
      },
    });
    mocks.user = admin;

    const evento = await prisma.evento.create({
      data: {
        nome: "Evento Sorteio",
        slug: "evento-sorteio",
        aldeiaId: aldeia.id,
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86400000),
      },
    });

    persistCommit = async (jogo: any, clientSeedCommit: string | null = null) => {
      const commit = buildPreSaleCommit(jogo.id, clientSeedCommit);
      await prisma.$transaction(async (tx: any) => {
        await persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: admin.id,
          aldeiaId: evento.aldeiaId,
          jogoNome: jogo.nome,
          commit,
        });
      });
      return commit;
    };

    const makeJogo = async (nome: string, tipo: string, config: Record<string, unknown>) => {
      const jogo = await prisma.jogo.create({
        data: {
          nome,
          tipo,
          precoCents: 200,
          stockInicial: 500,
          stockAtual: 500,
          totalParticipacoes: 0,
          totalAngariado: 0,
          estado: "aberto",
          eventoId: evento.id,
          configuracao: JSON.stringify(config),
        },
      });
      if (shouldPreCommitOnCreate(tipo, jogo.modoSorteio)) {
        await persistCommit(jogo);
      }
      return jogo.id;
    };

    rifaTesteId = await makeJogo("Rifa Teste", "rifa", {
      numeroInicial: 1,
      numeroFinal: 100,
      numeroBlocos: 1,
    });
    rifaLegacyId = await makeJogo("Rifa Legacy", "rifa", {
      numeroInicial: 1,
      numeroFinal: 100,
      numeroBlocos: 1,
    });
    euroId = await makeJogo("Euro Sorteio", "euromilhoes", { premioValor: 1000 });
    tombolaId = await makeJogo("Tombola Teste", "tombola", {
      numeroInicial: 1,
      numeroFinal: 3,
      numeroBlocos: 1,
    });

    // Rifa (formato novo): 1 participação = 1 número, 1..100 (garante vencedor)
    await prisma.participacao.createMany({
      data: Array.from({ length: 100 }, (_, i) => ({
        jogoId: rifaTesteId,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    // Rifa legacy: {numeros: [N]} numa participação
    await prisma.participacao.createMany({
      data: Array.from({ length: 100 }, (_, i) => ({
        jogoId: rifaLegacyId,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numeros: [i + 1] }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    // Euromilhões: grelha aberta + 1 participação por número (formato M4)
    const grelha = await prisma.grelhaEuromilhoes.create({
      data: {
        jogoId: euroId,
        numero: 1,
        estado: "aberta",
        numerosOcupados: JSON.stringify(Array.from({ length: 50 }, (_, i) => i + 1)),
      },
    });
    await prisma.participacao.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        jogoId: tombolaId,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    await prisma.participacao.createMany({
      data: Array.from({ length: 50 }, (_, i) => ({
        jogoId: euroId,
        userId: comprador.id,
        grelhaId: grelha.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        numerosSelecionados: JSON.stringify([i + 1]),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    teardownTestDatabase();
  });

  beforeEach(async () => {
    mocks.user = admin;
    await prisma.rateLimit.deleteMany({});
  });

  it("teste rifa (formato novo {numero}) encontra o vencedor do número sorteado", async () => {
    const res = await testePOST(req({ jogoId: rifaTesteId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.modoTeste).toBe(true);

    const numeroVencedor = body.data.resultado.numeroVencedor;
    expect(numeroVencedor).toBeGreaterThanOrEqual(1);
    expect(numeroVencedor).toBeLessThanOrEqual(100);

    // Com 1..100 vendidos, há exatamente 1 vencedor com o número sorteado
    expect(body.data.vencedores).toBe(1);
    expect(body.data.vencedoresDetalhes[0].numero).toBe(numeroVencedor);
    expect(body.data.vencedoresDetalhes[0].userNome).toBe("Comprador Sorteio");
    expect(body.data.vencedoresDetalhes[0].userId).toBe(comprador.id);
  });

  it("teste rifa legacy ({numeros:[N]}) também encontra vencedores", async () => {
    const res = await testePOST(req({ jogoId: rifaLegacyId }));
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.vencedores).toBe(1);
    const numeroVencedor = body.data.resultado.numeroVencedor;
    expect(body.data.vencedoresDetalhes[0].numero).toBe(numeroVencedor);
  });

  it("teste euromilhões sorteia 1-50 e encontra a participação do número", async () => {
    const res = await testePOST(req({ jogoId: euroId }));
    const body = await res.json();
    expect(body.success).toBe(true);
    const numeroVencedor = body.data.resultado.numeroVencedor;
    expect(numeroVencedor).toBeGreaterThanOrEqual(1);
    expect(numeroVencedor).toBeLessThanOrEqual(50);
    expect(body.data.vencedores).toBe(1);
    expect(body.data.vencedoresDetalhes[0].numero).toBe(numeroVencedor);
  });

  it("tombola usa números únicos e consegue simular e concluir o sorteio", async () => {
    const simulation = await testePOST(req({ jogoId: tombolaId }));
    expect(simulation.status).toBe(200);
    const simulationBody = await simulation.json();
    expect(simulationBody.data.vencedores).toBe(1);
    expect([1, 2, 3]).toContain(simulationBody.data.resultado.numeroVencedor);

    const commit = await sorteiosPATCH(req({ jogoId: tombolaId, action: "commit" }));
    expect(commit.status).toBe(200);
    const reveal = await sorteiosPOST(req({ jogoId: tombolaId, dryRun: false }));
    expect(reveal.status).toBe(200);
    const revealBody = await reveal.json();
    expect(revealBody.vencedorId).toBeTruthy();

    const [jogo, sorteio] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: tombolaId } }),
      prisma.sorteio.findFirst({ where: { jogoId: tombolaId } }),
    ]);
    expect(jogo.isFinalizado).toBe(true);
    expect(sorteio.fase).toBe("revelado");
  });

  it("raspadinha não pode receber um segundo sorteio final", async () => {
    const raspadinha = await prisma.jogo.create({
      data: {
        nome: "Raspadinha sem sorteio final",
        tipo: "raspadinha",
        precoCents: 200,
        stockInicial: 1,
        stockAtual: 1,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({
          premios: [{ nome: "Prémio", percentagem: 100, valorDinheiroAlternative: 5 }],
        }),
      },
    });
    const raspadinhaId = raspadinha.id;
    await prisma.participacao.create({
      data: {
        jogoId: raspadinhaId,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ resultadoRaspe: "Prémio" }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      },
    });

    const commit = await sorteiosPATCH(req({ jogoId: raspadinhaId, action: "commit" }));
    expect(commit.status).toBe(400);
    const reveal = await sorteiosPOST(req({ jogoId: raspadinhaId, dryRun: false }));
    expect(reveal.status).toBe(400);
    const jogo = await prisma.jogo.findUnique({ where: { id: raspadinhaId } });
    expect(jogo.isFinalizado).toBe(false);
  });

  it("commit + reveal real: hash do compromisso verificado, vencedor persistido, notificações criadas", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Real",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 100,
        stockAtual: 100,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100, numeroBlocos: 1 }),
      },
    });
    const clientSeed = "client-seed-teste-123";
    const commit = hashClientSeed(clientSeed);
    await persistCommit(jogo, commit);

    await prisma.participacao.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    // Passo 1 — fechar o compromisso já publicado antes das participações
    const commitRes = await sorteiosPATCH(
      req({ jogoId: jogo.id, action: "commit", clientSeedCommit: commit })
    );
    expect(commitRes.status).toBe(200);
    const commitBody = await commitRes.json();
    expect(commitBody.hash).toBeTruthy();

    const jogoComprometido = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoComprometido.hashSorteio).toBe(commitBody.hash);
    expect(jogoComprometido.estado).toBe("fechado");
    expect(await prisma.auditLog.count({
      where: { action: "sorteio.pre_commit", resourceId: jogo.id },
    })).toBe(1);
    expect(await prisma.auditLog.count({
      where: { action: "sorteio.close_pre_commit", resourceId: jogo.id },
    })).toBe(1);
    expect(jogoComprometido.seedSorteio).toBeTruthy();
    expect(jogoComprometido.clientSeedCommit).toBe(commit);

    const sorteioPendente = await prisma.sorteio.findFirst({
      where: { jogoId: jogo.id, fase: "pendente" },
    });
    expect(sorteioPendente).toBeTruthy();
    expect(sorteioPendente.clientSeedCommit).toBe(commit);
    expect(sorteioPendente.seed).toBe(jogoComprometido.seedSorteio);
    expect(computeCommitHash(
      sorteioPendente.seed,
      sorteioPendente.commitSalt,
      jogo.id,
      sorteioPendente.createdAt.toISOString(),
      sorteioPendente.clientSeedCommit,
    )).toBe(commitBody.hash);

    // Passo 2 — reveal com a seed correta
    const revealRes = await sorteiosPOST(
      req({ jogoId: jogo.id, clientSeed, dryRun: false })
    );
    expect(revealRes.status).toBe(200);
    const revealBody = await revealRes.json();
    expect(revealBody.success).toBe(true);
    expect(revealBody.vencedorId).toBeTruthy();
    expect(revealBody.notificados).toBe(5);

    // Vencedor persistido
    const vencedor = await prisma.participacao.findUnique({
      where: { id: revealBody.vencedorId },
    });
    expect(vencedor.ganhador).toBe(true);

    // Jogo finalizado
    const jogoFinal = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoFinal.isFinalizado).toBe(true);
    expect(jogoFinal.sorteado).toBe(revealBody.resultado);
    expect(jogoFinal.dataSorteio).toBeTruthy();

    // Sorteio revelado
    const sorteioRevelado = await prisma.sorteio.findFirst({
      where: { jogoId: jogo.id, fase: "revelado" },
    });
    expect(sorteioRevelado).toBeTruthy();
    expect(sorteioRevelado.resultado).toBe(String(revealBody.resultado));
    expect(sorteioRevelado.seed).toBe(jogoComprometido.seedSorteio);
    expect(sorteioRevelado.hash).toBe(commitBody.hash);
    expect(await prisma.auditLog.count({
      where: { action: "sorteio.reveal", resourceId: jogo.id },
    })).toBe(1);

    const verificationResponse = await verificarGET(
      req({}),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(verificationResponse.status).toBe(200);
    const verification = await verificationResponse.json();
    expect(verification.sorteio.commit.hash).toBe(commitBody.hash);
    expect(verification.sorteio.commit.clientSeedCommit).toBe(commit);
    expect(verification.sorteio.commit.timestamp).toBe(sorteioPendente.createdAt.toISOString());
    expect(verification.sorteio.reveal.seed).toBe(jogoComprometido.seedSorteio);
    expect(verification.sorteio.reveal.clientSeed).toBe(clientSeed);
    expect(verification.sorteio.reveal.finalHash).toBe(
      computeFinalHash(jogoComprometido.seedSorteio, clientSeed),
    );
    expect(verification.verificacao.commitValido).toBe(true);
    expect(verification.verificacao.finalHashValido).toBe(true);

    // Notificações tipo 'sorteio' para todos os participantes
    const notificacoes = await prisma.notificacao.findMany({
      where: { userId: comprador.id, tipo: "sorteio" },
    });
    expect(notificacoes.length).toBeGreaterThanOrEqual(5);
    expect(notificacoes[0].titulo).toContain("Sorteio concluído");
  });

  it("dry-run nunca revela a seed real de um compromisso pendente", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Dry Run Seed",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 1,
        stockAtual: 0,
        totalParticipacoes: 1,
        totalAngariado: 2,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 1 }),
        seedSorteio: "seed-real-que-nao-pode-ser-revelada",
        hashSorteio: "a".repeat(64),
      },
    });
    await prisma.sorteio.create({
      data: {
        jogoId: jogo.id,
        seed: "seed-real-que-nao-pode-ser-revelada",
        hash: "a".repeat(64),
        preCommitHash: "a".repeat(64),
        commitSalt: "salt-teste",
        resultado: "",
        fase: "pendente",
      },
    });
    const verificationBeforeReveal = await verificarGET(
      req({}),
      { params: Promise.resolve({ id: jogo.id }) },
    );
    expect(verificationBeforeReveal.status).toBe(200);
    const verificationBeforeRevealBody = await verificationBeforeReveal.json();
    expect(verificationBeforeRevealBody.sorteio.fase).toBe("pendente");
    expect(verificationBeforeRevealBody.sorteio.reveal).toBeNull();

    await prisma.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      },
    });

    const response = await sorteiosPOST(req({ jogoId: jogo.id, dryRun: true }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.seedRevelada).not.toBe("seed-real-que-nao-pode-ser-revelada");

    const [jogoDepois, sorteioDepois] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogo.id } }),
      prisma.sorteio.findUnique({ where: { jogoId: jogo.id } }),
    ]);
    expect(jogoDepois.seedSorteio).toBe("seed-real-que-nao-pode-ser-revelada");
    expect(jogoDepois.isFinalizado).toBe(false);
    expect(sorteioDepois.fase).toBe("pendente");
  });

  it("não fecha jogo com pagamentos pendentes após pré-compromisso", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa com pagamento pendente",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 10,
        stockAtual: 9,
        totalParticipacoes: 1,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 10 }),
      },
    });
    await persistCommit(jogo);
    await prisma.participacao.createMany({
      data: [
        {
          jogoId: jogo.id,
          userId: comprador.id,
          dadosParticipacao: JSON.stringify({ numero: 1 }),
          valorPagoCents: 200,
          metodoPagamento: "saldo",
          estadoPagamento: "concluido",
        },
        {
          jogoId: jogo.id,
          userId: comprador.id,
          dadosParticipacao: JSON.stringify({ numero: 2 }),
          valorPagoCents: 200,
          metodoPagamento: "mbway",
          estadoPagamento: "pendente",
        },
      ],
    });

    const response = await sorteiosPATCH(req({ jogoId: jogo.id, action: "commit" }));
    expect(response.status).toBe(409);
    const [jogoDepois, sorteios] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogo.id } }),
      prisma.sorteio.count({ where: { jogoId: jogo.id } }),
    ]);
    expect(jogoDepois.estado).toBe("aberto");
    expect(jogoDepois.hashSorteio).toBeTruthy();
    expect(jogoDepois.seedSorteio).toBeTruthy();
    expect(sorteios).toBe(1);
  });

  it("rejeita compromisso tardio quando já existem participações pagas", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Legacy sem pré-compromisso",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 10,
        stockAtual: 9,
        totalParticipacoes: 1,
        totalAngariado: 2,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 10 }),
      },
    });
    await prisma.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      },
    });

    const response = await sorteiosPATCH(req({ jogoId: jogo.id, action: "commit" }));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe("PRE_COMMIT_REQUIRED");

    const [jogoDepois, sorteios] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogo.id } }),
      prisma.sorteio.count({ where: { jogoId: jogo.id } }),
    ]);
    expect(jogoDepois.estado).toBe("aberto");
    expect(jogoDepois.hashSorteio).toBeNull();
    expect(jogoDepois.seedSorteio).toBeNull();
    expect(sorteios).toBe(0);
  });

  it("sorteio sem vencedor fica revelado e finalizado, sem permitir repetição", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Poio Sem Vencedor",
        tipo: "poio_da_vaca",
        precoCents: 200,
        stockInicial: 1,
        stockAtual: 0,
        totalParticipacoes: 1,
        totalAngariado: 2,
        estado: "fechado",
        eventoId: (await prisma.evento.findFirst()).id,
        dimensoesCampo: JSON.stringify({ x: 1, y: 1 }),
        configuracao: JSON.stringify({ letras: ["A"], numerosPorLetra: 1 }),
      },
    });
    const clientSeed = "poio-sem-vencedor";
    await persistCommit(jogo, hashClientSeed(clientSeed));
    await prisma.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ letra: "Z", numero: 99 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      },
    });

    await sorteiosPATCH(req({
      jogoId: jogo.id,
      action: "commit",
      clientSeedCommit: hashClientSeed(clientSeed),
    }));

    const reveal = await sorteiosPOST(req({ jogoId: jogo.id, clientSeed, dryRun: false }));
    expect(reveal.status).toBe(200);
    const body = await reveal.json();
    expect(body.vencedorId).toBeNull();
    expect(body.vencedorNome).toBe("Sem vencedor");
    expect(body.resultado).toBe("A1");

    const [jogoFinal, sorteio, vencedores] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogo.id } }),
      prisma.sorteio.findFirst({ where: { jogoId: jogo.id } }),
      prisma.vencedorSorteio.count({ where: { sorteio: { jogoId: jogo.id } } }),
    ]);
    expect(jogoFinal.isFinalizado).toBe(true);
    expect(sorteio.fase).toBe("revelado");
    expect(vencedores).toBe(0);

    const retry = await sorteiosPOST(req({ jogoId: jogo.id, clientSeed, dryRun: false }));
    expect(retry.status).toBe(400);
  });

  it("reveal com client seed adulterada é rejeitado (400)", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Adulterada",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 100,
        stockAtual: 100,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100, numeroBlocos: 1 }),
      },
    });
    const commit = hashClientSeed("seed-legitima");
    await persistCommit(jogo, commit);
    await prisma.participacao.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    await sorteiosPATCH(req({ jogoId: jogo.id, action: "commit", clientSeedCommit: commit }));

    const revealRes = await sorteiosPOST(
      req({ jogoId: jogo.id, clientSeed: "seed-adulterada", dryRun: false })
    );
    expect(revealRes.status).toBe(400);
    const body = await revealRes.json();
    expect(body.error).toContain("não corresponde ao compromisso");

    // Nada foi persistido
    const jogoAdulterado = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoAdulterado.isFinalizado).toBe(false);
  });

  it("reveal sem client seed (com compromisso) é rejeitado", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Sem Seed",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 100,
        stockAtual: 100,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100, numeroBlocos: 1 }),
      },
    });
    const clientSeedCommit = hashClientSeed("x");
    await persistCommit(jogo, clientSeedCommit);
    await prisma.participacao.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    await sorteiosPATCH(
      req({ jogoId: jogo.id, action: "commit", clientSeedCommit })
    );
    const revealRes = await sorteiosPOST(req({ jogoId: jogo.id, dryRun: false }));
    expect(revealRes.status).toBe(400);
    const body = await revealRes.json();
    expect(body.error).toContain("obrigatória");
  });

  it("dryRun simula sem persistir vencedores nem finalizar o jogo", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Dry",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 100,
        stockAtual: 100,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100, numeroBlocos: 1 }),
      },
    });
    await prisma.participacao.createMany({
      data: Array.from({ length: 4 }, (_, i) => ({
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    const clientSeed = "seed-dry-run";
    const inicioDryRun = new Date();
    // Simulação sem commit persistente: deve funcionar sem alterar o jogo.
    const res = await sorteiosPOST(
      req({ jogoId: jogo.id, clientSeed, dryRun: true })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.dryRun).toBe(true);
    expect(body.vencedorId).toBeTruthy();

    // Nada persistido
    const ganhadores = await prisma.participacao.count({
      where: { jogoId: jogo.id, ganhador: true },
    });
    expect(ganhadores).toBe(0);
    const jogoDry = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoDry.isFinalizado).toBe(false);
    expect(jogoDry.sorteado).toBe(null);

    const sorteiosPersistidos = await prisma.sorteio.count({ where: { jogoId: jogo.id } });
    expect(sorteiosPersistidos).toBe(0);
    const jogoSemCommit = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoSemCommit.hashSorteio).toBeNull();
    expect(jogoSemCommit.seedSorteio).toBeNull();

    const notificacoes = await prisma.notificacao.count({
      where: {
        tipo: "sorteio",
        userId: { in: (await prisma.participacao.findMany({ where: { jogoId: jogo.id }, select: { userId: true } })).map((p) => p.userId) },
        createdAt: { gt: inicioDryRun },
      },
    });
    expect(notificacoes).toBe(0);
  });

  it("commit sem clientSeedCommit mantém compatibilidade (reveal sem seed)", async () => {
    const jogo = await prisma.jogo.create({
      data: {
        nome: "Rifa Legacy Commit",
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 100,
        stockAtual: 100,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: (await prisma.evento.findFirst()).id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100, numeroBlocos: 1 }),
      },
    });
    await persistCommit(jogo);
    await prisma.participacao.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        jogoId: jogo.id,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: i + 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    const commitRes = await sorteiosPATCH(req({ jogoId: jogo.id, action: "commit" }));
    expect(commitRes.status).toBe(200);

    const revealRes = await sorteiosPOST(req({ jogoId: jogo.id, dryRun: false }));
    expect(revealRes.status).toBe(200);
    const body = await revealRes.json();
    expect(body.vencedorId).toBeTruthy();
    expect(body.notificados).toBe(3);
  });
});