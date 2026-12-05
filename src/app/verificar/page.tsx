'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Shield, Search, Check, X, Loader2, Hash, Calendar, MapPin, Trophy } from "lucide-react";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { LayoutHeader } from "@/components/layout-header";
import { toast } from "sonner";

interface VerificationResult {
  valido: boolean;
  mensagem: string;
  participacao?: {
    id: string;
    jogo: string;
    tipoJogo: string;
    aldeia: string;
    valorPago: number;
    data: string;
    ganhador: boolean;
    premioEntregue: boolean;
    resultado: string | null;
    verificavel?: boolean;
  };
}

function VerificarContent() {
  const searchParams = useSearchParams();
  // Valores iniciais derivados dos query params (sem setState no effect de montagem).
  const initialHash = searchParams.get("hash") || "";
  const initialId = searchParams.get("id") || "";

  const [hash, setHash] = useState(initialHash);
  const [participacaoId, setParticipacaoId] = useState(initialId);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const autoRanRef = useRef(false);

  const handleVerify = useCallback(async (signal?: AbortSignal) => {
    const id = participacaoId.trim();
    const h = hash.trim();
    if ((!id && !h) || signal?.aborted) return;

    setLoading(true);
    setResult(null);
    try {
      // Preferência: id → API de prova pública (QR com id)
      if (id) {
        const res = await fetch(`/api/participacoes/${encodeURIComponent(id)}/prova`, { signal });
        if (signal?.aborted) return;
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          if (!signal?.aborted) {
            setResult({
              valido: false,
              mensagem: err?.error || "Participação não encontrada.",
            });
          }
          return;
        }
        const data = await res.json();
        if (signal?.aborted) return;

        // Se o QR trouxe hash, confirmar que coincide
        const hashOk = !h || !data.hash || data.hash === h;
        setResult({
          valido: Boolean(data.hash) && hashOk && (data.verificavel !== false),
          mensagem: !hashOk
            ? "O hash do bilhete não coincide com o registo. Pode ter sido adulterado."
            : data.verificavel
              ? "Participação encontrada e hash verificável no sistema."
              : data.hash
                ? "Participação encontrada. O compromisso criptográfico completo pode ainda não estar disponível (ex.: aguarda revelação)."
                : "Participação encontrada sem hash de verificação.",
          participacao: {
            id: data.id,
            jogo: data.jogoNome,
            tipoJogo: data.jogoTipo,
            aldeia: data.aldeia,
            valorPago: data.valorPago,
            data: data.data,
            ganhador: data.ganhador,
            premioEntregue: data.premioEntregue,
            resultado: data.resultado,
            verificavel: data.verificavel,
          },
        });
        if (data.hash && !h) setHash(data.hash);
        return;
      }

      // Fallback: só hash → endpoint verificar-publico
      const res = await fetch("/api/verificar-publico", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hash: h }),
        signal,
      });
      if (signal?.aborted) return;
      const data = await res.json();
      if (!signal?.aborted) setResult(data);
    } catch {
      if (!signal?.aborted) {
        setResult({ valido: false, mensagem: "Erro ao verificar. Tente novamente." });
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [hash, participacaoId]);

  // Auto-verificação uma vez quando há hash/id (vindos do QR ou URL).
  useEffect(() => {
    if (autoRanRef.current) return;
    if (!hash.trim() && !participacaoId.trim()) return;
    autoRanRef.current = true;
    const controller = new AbortController();
    void handleVerify(controller.signal);
    return () => controller.abort();
  }, [hash, participacaoId, handleVerify]);

  const getJogoIcon = (tipo: string) => {
    switch (tipo) {
      case "rifa": return "🎯";
      case "euromilhoes": return "🎲";
      case "poio_da_vaca": return "🐄";
      case "raspadinha": return "🎰";
      default: return "🎮";
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="container max-w-2xl mx-auto px-4 py-12">
        <div className="text-center mb-8">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-primary/10 flex items-center justify-center">
            <Shield className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-3xl font-serif font-bold mb-2">Verificar Participação</h1>
          <p className="text-muted-foreground">
            Usa o QR do bilhete ou cola o hash / ID da participação para confirmar autenticidade.
          </p>
        </div>

        <Card className="mb-6">
          <CardContent className="p-6 space-y-3">
            <div className="relative">
              <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={hash}
                onChange={(e) => {
                  setHash(e.target.value);
                  setResult(null);
                  autoRanRef.current = false;
                }}
                placeholder="Hash de verificação..."
                className="pl-10 font-mono text-sm"
                onKeyDown={(e) => e.key === "Enter" && handleVerify()}
              />
            </div>
            <Input
              value={participacaoId}
              onChange={(e) => {
                setParticipacaoId(e.target.value);
                setResult(null);
                autoRanRef.current = false;
              }}
              placeholder="ID da participação (opcional, vem no QR)..."
              className="font-mono text-sm"
              onKeyDown={(e) => e.key === "Enter" && handleVerify()}
            />
            <Button
              onClick={() => handleVerify()}
              disabled={loading || (!hash.trim() && !participacaoId.trim())}
              className="w-full"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
              Verificar
            </Button>
          </CardContent>
        </Card>

        {result && (
          <Card className={result.valido ? "border-green-500/30" : "border-red-500/30"}>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${result.valido ? "bg-green-500/20" : "bg-red-500/20"}`}>
                  {result.valido ? <Check className="w-5 h-5 text-green-600" /> : <X className="w-5 h-5 text-red-600" />}
                </div>
                <div>
                  <CardTitle className={result.valido ? "text-green-700" : "text-red-700"}>
                    {result.valido ? "Válida" : "Inválida / incompleta"}
                  </CardTitle>
                  <CardDescription>{result.mensagem}</CardDescription>
                </div>
              </div>
            </CardHeader>
            {result.participacao && (
              <CardContent className="space-y-4">
                <div className="text-center">
                  <span className="text-3xl">{getJogoIcon(result.participacao.tipoJogo)}</span>
                  <h3 className="text-lg font-bold mt-2">{result.participacao.jogo}</h3>
                  <Badge variant="outline" className="mt-1">{result.participacao.tipoJogo}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Aldeia:</span>
                    <span className="font-medium">{result.participacao.aldeia}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Valor:</span>
                    <span className="font-medium ml-1">{formatCurrency(result.participacao.valorPago)}</span>
                  </div>
                  <div className="flex items-center gap-2 col-span-2">
                    <Calendar className="w-4 h-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Data:</span>
                    <span className="font-medium">{formatDateTime(result.participacao.data)}</span>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 flex-wrap">
                  {result.participacao.ganhador && (
                    <Badge className="bg-amber-500/20 text-amber-700 border-amber-500/30">
                      <Trophy className="w-3 h-3 mr-1" /> GANHADOR
                    </Badge>
                  )}
                  {result.participacao.premioEntregue && (
                    <Badge className="bg-green-500/20 text-green-700 border-green-500/30">
                      <Check className="w-3 h-3 mr-1" /> PRÉMIO ENTREGUE
                    </Badge>
                  )}
                  {!result.participacao.ganhador && (
                    <Badge variant="secondary">SEM PRÉMIO / AGUARDA</Badge>
                  )}
                </div>

                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      const q = new URLSearchParams();
                      if (participacaoId.trim()) q.set("id", participacaoId.trim());
                      if (hash.trim()) q.set("hash", hash.trim());
                      const url = `${window.location.origin}/verificar?${q.toString()}`;
                      navigator.clipboard.writeText(url);
                      toast("Link copiado!");
                    }}
                  >
                    Partilhar Resultado
                  </Button>
                </div>
              </CardContent>
            )}
          </Card>
        )}

        <div className="mt-8 text-center text-xs text-muted-foreground space-y-1">
          <p>Esta verificação confirma que o registo existe no sistema e, quando possível, que o hash criptográfico é íntegro.</p>
          <p>Dados pessoais do jogador não são expostos nesta página pública.</p>
        </div>
      </div>
    </div>
  );
}

export default function VerificarPage() {
  return (
    <LayoutHeader>
      <Suspense fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }>
        <VerificarContent />
      </Suspense>
    </LayoutHeader>
  );
}
