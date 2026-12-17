import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api-client", () => ({ apiRequest: (url: string) => fetch(url) }));
vi.mock("@/components/games/game-list", () => ({
  GameList: ({ jogos }: { jogos: Array<{ nome: string }> }) => <div data-testid="games">{jogos.map((j) => j.nome).join(",") || "Jogos carregados"}</div>,
}));
vi.mock("@/components/wallet/wallet-card", () => ({
  WalletCard: ({ wallet, error, onRetry }: { wallet: { saldo: number } | null; error: string | null; onRetry: () => void }) =>
    <section data-testid="wallet">{error ? <div role="alert">{error}<button onClick={onRetry}>Tentar novamente</button></div> : <span>Saldo: {wallet?.saldo ?? 0}</span>}</section>,
}));
vi.mock("@/components/leaderboard/leaderboard-list", () => ({ LeaderboardList: () => <div>Ranking carregado</div> }));
vi.mock("@/components/modals/aldeia-wizard-modal", () => ({ AldeiaWizardModal: () => null }));
vi.mock("@/components/modals/participacao-confirmacao-modal", () => ({ ParticipacaoConfirmacaoModal: () => null }));
vi.mock("@/components/modals/prova-jogo-modal", () => ({ ProvaJogoModal: () => null }));
vi.mock("@/components/modals", () => ({
  NumberSelectorModal: () => null, PoioDaVacaModal: () => null, PaymentModal: () => null,
  ConfirmModal: () => null, VictoryCelebration: () => null,
}));
vi.mock("../features/cliente/cliente-stat-cards", () => ({ ClienteStatCards: () => <div>Estatísticas carregadas</div> }));
vi.mock("../features/cliente/cliente-participacao-card", () => ({ ClienteParticipacaoCard: () => <div>Participação carregada</div> }));
vi.mock("../features/cliente/cliente-extrato-list", () => ({ ClienteExtratoList: () => <div>Extrato carregado</div> }));
vi.mock("../features/cliente/cliente-pagination", () => ({ ClientePagination: () => null }));

import { ClienteDashboard } from "../features/cliente/cliente-dashboard";

const urls = ["/api/participacoes", "/api/jogos?ativos=true", "/api/wallet", "/api/users/perfil"];
const success = (url: string) => {
  if (url === urls[0]) return { data: [] };
  if (url === urls[1]) return { data: [{ id: "j1", nome: "Jogo de teste", tipo: "rifa", preco: 1, configuracao: {} }] };
  if (url === urls[2]) return { saldo: 25, transacoes: [] };
  return { data: { id: "u1", role: "user", aldeiaId: "a1", aldeia: { nome: "Aldeia Teste" } } };
};
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

describe("F7 — isolamento de falhas do dashboard do cliente", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    return jsonResponse(success(url));
  })));
  afterEach(() => vi.unstubAllGlobals());

  it("mantém três secções funcionais quando a wallet falha por erro de rede e permite retry", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === urls[2]) throw new Error("Network");
      return jsonResponse(success(url));
    });
    render(<ClienteDashboard />);
    await waitFor(() => expect(screen.getByText(/Erro ao carregar carteira: Network/)).toBeInTheDocument());
    expect(screen.getByText("Jogo de teste")).toBeInTheDocument();
    expect(screen.getByText("Estatísticas carregadas")).toBeInTheDocument();
    expect(screen.getByText("Os Meus Jogos")).toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText(/Application error|Something went wrong|error boundary/i)).not.toBeInTheDocument();

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => jsonResponse(success(String(input))));
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.getByText("Saldo: 25")).toBeInTheDocument());
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === urls[2]).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("mantém três secções funcionais quando jogos devolve HTTP 500", async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      return url === urls[1] ? jsonResponse({ error: "Internal Server Error" }, 500) : jsonResponse(success(url));
    });
    render(<ClienteDashboard />);
    await waitFor(() => expect(screen.getByText(/Erro ao carregar jogos: HTTP 500/)).toBeInTheDocument());
    expect(screen.getByText("Saldo: 25")).toBeInTheDocument();
    expect(screen.getByText("Estatísticas carregadas")).toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText(/Application error|Something went wrong|error boundary/i)).not.toBeInTheDocument();
  });

  it("apresenta os quatro erros sem activar um error boundary quando todas as chamadas falham", async () => {
    vi.mocked(fetch).mockImplementation(async () => { throw new Error("Network indisponível"); });
    render(<ClienteDashboard />);
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(4));
    expect(screen.getByText(/Erro ao carregar participações/)).toBeInTheDocument();
    expect(screen.getByText(/Erro ao carregar jogos/)).toBeInTheDocument();
    expect(screen.getByText(/Erro ao carregar carteira/)).toBeInTheDocument();
    expect(screen.getByText(/Erro ao carregar perfil/)).toBeInTheDocument();
    expect(screen.queryByText(/Application error|Something went wrong|error boundary/i)).not.toBeInTheDocument();
  });

  it("renderiza o dashboard normalmente quando as quatro chamadas funcionam", async () => {
    render(<ClienteDashboard />);
    await waitFor(() => expect(screen.getByText("Jogo de teste")).toBeInTheDocument());
    expect(screen.getByText("Saldo: 25")).toBeInTheDocument();
    expect(screen.getByText("Estatísticas carregadas")).toBeInTheDocument();
    expect(screen.getByText("Os Meus Jogos")).toBeInTheDocument();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(screen.queryByText(/Application error|Something went wrong|error boundary/i)).not.toBeInTheDocument();
  });
});
