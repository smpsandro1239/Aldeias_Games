"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  CONSENTIMENTO_OPCOES,
  CONSENTIMENTO_TIPOS,
  CONSENTIMENTO_VERSAO_ATUAL,
  type ConsentimentoTipo,
} from "@/lib/consentimentos";

type ConsentState = Record<ConsentimentoTipo, boolean>;

const INITIAL_STATE: ConsentState = {
  marketing: false,
  comunicacoes: false,
  cookies_analiticos: false,
};

interface ConsentimentoResposta {
  tipo: string;
  concedido: boolean;
  versaoTexto: string;
  data: string;
}

export function ProfileConsents() {
  const [consents, setConsents] = useState<ConsentState>(INITIAL_STATE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<ConsentimentoTipo | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await apiRequest("/api/consentimentos");
        if (!response.ok) return;
        const data = (await response.json()) as ConsentimentoResposta[];
        if (!active || !Array.isArray(data)) return;
        const next: ConsentState = { ...INITIAL_STATE };
        for (const item of data) {
          if ((CONSENTIMENTO_TIPOS as readonly string[]).includes(item.tipo)) {
            next[item.tipo as ConsentimentoTipo] = Boolean(item.concedido);
          }
        }
        setConsents(next);
      } catch {
        // Mantém os valores por omissão se não for possível carregar.
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (tipo: ConsentimentoTipo, concedido: boolean) => {
    const previous = consents[tipo];
    setConsents((current) => ({ ...current, [tipo]: concedido }));
    setSaving(tipo);

    try {
      const response = await apiRequest("/api/consentimentos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo,
          concedido,
          versaoTexto: CONSENTIMENTO_VERSAO_ATUAL,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Erro ao atualizar consentimento");
      }
      toast.success("Preferência de consentimento atualizada");
    } catch (error) {
      setConsents((current) => ({ ...current, [tipo]: previous }));
      const message = error instanceof Error ? error.message : "Erro ao atualizar consentimento";
      toast.error(message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>Consentimentos</span>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-4">
          {CONSENTIMENTO_OPCOES.map((option) => (
            <div key={option.tipo} className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <Label htmlFor={`consent-${option.tipo}`} className="cursor-pointer">
                  {option.label}
                </Label>
                <p className="text-xs text-muted-foreground">{option.descricao}</p>
              </div>
              <Switch
                id={`consent-${option.tipo}`}
                checked={consents[option.tipo]}
                onCheckedChange={(checked) => handleToggle(option.tipo, checked)}
                disabled={loading || saving === option.tipo}
                aria-label={option.label}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground/80 border-t border-outline-variant/10 pt-4">
          Podes retirar o consentimento a qualquer momento. Ver{" "}
          <a href="/privacidade" className="text-primary hover:underline">
            Política de Privacidade
          </a>
          .
        </p>
      </CardContent>
    </Card>
  );
}
