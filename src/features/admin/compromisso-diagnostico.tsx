"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { apiRequest } from "@/lib/api-client";
import { showParticipacaoError } from "@/lib/api-error-display";

interface DiagnosticoCompromisso {
  jogoId: string;
  nome: string;
  tipo: string;
  estado: string;
  aldeiaId: string;
  aldeiaNome: string | null;
  requerCompromisso: boolean;
  temCompromisso: boolean;
  compromissoValido: boolean;
  hashSorteio: string | null;
  totalParticipacoes: number;
  participacoesPagas: number;
  podeCriarCompromisso: boolean;
  motivoBloqueio: string | null;
}

function EstadoCompromisso({ diagnostico }: { diagnostico: DiagnosticoCompromisso }) {
  if (!diagnostico.requerCompromisso) {
    return (
      <span className="inline-flex items-center gap-2 text-muted-foreground">
        <ShieldAlert className="h-4 w-4" />
        Não aplicável (sem fluxo de compromisso)
      </span>
    );
  }
  if (diagnostico.compromissoValido) {
    return (
      <span className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
        <ShieldCheck className="h-4 w-4" />
        Compromisso válido — o jogo pode vender
      </span>
    );
  }
  if (diagnostico.temCompromisso) {
    return (
      <span className="inline-flex items-center gap-2 text-destructive">
        <ShieldAlert className="h-4 w-4" />
        Compromisso inconsistente — requer intervenção técnica
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-amber-600 dark:text-amber-400">
      <ShieldAlert className="h-4 w-4" />
      Sem compromisso pré-venda — vendas bloqueadas
    </span>
  );
}

export function CompromissoDiagnostico() {
  const searchParams = useSearchParams();
  const jogoIdDaUrl = searchParams.get("jogoId") || "";

  const [manualJogoId, setManualJogoId] = useState<{ url: string; value: string } | null>(null);
  const jogoIdInput = manualJogoId?.url === jogoIdDaUrl ? manualJogoId.value : jogoIdDaUrl;
  const [diagnostico, setDiagnostico] = useState<DiagnosticoCompromisso | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const diagnosticar = useCallback(async (jogoId: string) => {
    const id = jogoId.trim();
    if (!id) {
      toast.error("Indique o ID do jogo");
      return;
    }
    setLoading(true);
    setConfirmando(false);
    try {
      const response = await apiRequest(`/api/jogos/${encodeURIComponent(id)}/compromisso`);
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setDiagnostico(null);
        showParticipacaoError(data, { jogoId: id, fallback: "Erro ao diagnosticar o jogo" });
        return;
      }
      setDiagnostico(data as DiagnosticoCompromisso);
    } catch {
      toast.error("Erro ao diagnosticar o jogo");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!jogoIdDaUrl) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return diagnosticar(jogoIdDaUrl);
    });
    return () => {
      active = false;
    };
  }, [jogoIdDaUrl, diagnosticar]);

  const criarCompromisso = useCallback(async () => {
    if (!diagnostico) return;
    setCreating(true);
    try {
      const response = await apiRequest(
        `/api/jogos/${encodeURIComponent(diagnostico.jogoId)}/compromisso`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        showParticipacaoError(data, {
          jogoId: diagnostico.jogoId,
          fallback: "Não foi possível publicar o compromisso",
        });
        if (data?.diagnostico) setDiagnostico(data.diagnostico as DiagnosticoCompromisso);
        else await diagnosticar(diagnostico.jogoId);
        setConfirmando(false);
        return;
      }
      toast.success("Compromisso pré-venda publicado. O jogo já pode vender.");
      setConfirmando(false);
      await diagnosticar(diagnostico.jogoId);
    } catch {
      toast.error("Erro ao publicar o compromisso");
    } finally {
      setCreating(false);
    }
  }, [diagnostico, diagnosticar]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="font-headline text-2xl font-bold">Compromisso do Sorteio</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Diagnostique jogos bloqueados com o erro &quot;compromisso de sorteio válido&quot; e, quando
          o jogo ainda não tem vendas, publique o compromisso pré-venda para desbloquear as vendas.
        </p>
      </div>

      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void diagnosticar(jogoIdInput);
        }}
      >
        <div className="flex flex-1 items-center gap-3 rounded-xl bg-surface-container-high px-4 py-3">
          <KeyRound className="h-5 w-5 shrink-0 text-primary" />
          <input
            type="text"
            value={jogoIdInput}
            onChange={(e) => setManualJogoId({ url: jogoIdDaUrl, value: e.target.value })}
            className="min-w-0 flex-1 bg-transparent outline-none"
            placeholder="ID do jogo (ex.: cm...)"
          />
        </div>
        <Button type="submit" disabled={loading} className="py-3">
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
          Diagnosticar
        </Button>
      </form>

      {diagnostico && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container p-5">
            <h2 className="font-headline text-lg font-semibold">{diagnostico.nome}</h2>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Tipo / Estado</dt>
                <dd className="mt-1">
                  {diagnostico.tipo} · {diagnostico.estado}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Aldeia</dt>
                <dd className="mt-1">{diagnostico.aldeiaNome || diagnostico.aldeiaId}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Compromisso</dt>
                <dd className="mt-1">
                  <EstadoCompromisso diagnostico={diagnostico} />
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Participações</dt>
                <dd className="mt-1">
                  {diagnostico.totalParticipacoes} registada(s) · {diagnostico.participacoesPagas} paga(s)
                </dd>
              </div>
              {diagnostico.hashSorteio && (
                <div className="sm:col-span-2">
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">Hash do compromisso</dt>
                  <dd className="mt-1 break-all font-mono text-xs">{diagnostico.hashSorteio}</dd>
                </div>
              )}
            </dl>
          </div>

          {diagnostico.compromissoValido && (
            <Alert className="border-emerald-500/40 bg-emerald-500/10">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <AlertTitle>Compromisso válido</AlertTitle>
              <AlertDescription>
                Este jogo já tem um compromisso pré-venda consistente e pode vender normalmente. Se
                ainda vir o bloqueio, actualize a página — pode ter uma versão antiga em cache.
              </AlertDescription>
            </Alert>
          )}

          {diagnostico.podeCriarCompromisso && (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <AlertTitle>Publicar compromisso pré-venda</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>
                  Este jogo ainda não tem vendas, por isso é seguro publicar agora o compromisso
                  (seed + hash) que prova que o sorteio foi fixado antes das vendas. Depois disto,
                  as vendas ficam desbloqueadas.
                </p>
                {!confirmando ? (
                  <Button
                    type="button"
                    onClick={() => setConfirmando(true)}
                    className="bg-amber-600 text-white hover:bg-amber-700"
                  >
                    <KeyRound className="mr-2 h-4 w-4" />
                    Criar compromisso pré-venda
                  </Button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">Confirmar a publicação do compromisso?</span>
                    <Button
                      type="button"
                      onClick={() => void criarCompromisso()}
                      disabled={creating}
                      className="bg-amber-600 text-white hover:bg-amber-700"
                    >
                      {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Sim, publicar
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setConfirmando(false)} disabled={creating}>
                      Cancelar
                    </Button>
                  </div>
                )}
              </AlertDescription>
            </Alert>
          )}

          {!diagnostico.compromissoValido && !diagnostico.podeCriarCompromisso && diagnostico.motivoBloqueio && (
            <Alert className="border-destructive/40 bg-destructive/10">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              <AlertTitle>Não é possível resolver automaticamente</AlertTitle>
              <AlertDescription>{diagnostico.motivoBloqueio}</AlertDescription>
            </Alert>
          )}
        </div>
      )}
    </div>
  );
}
