"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ChevronDown } from "lucide-react";

interface Aldeia {
  id: string;
  nome: string;
  tipoOrganizacao?: string;
  email?: string;
  patrocinioEnabled?: boolean;
}

interface ToggleAldeiaTableProps {
  aldeias: Aldeia[];
  setExpandedAldeias: (s: Set<string>) => void;
}

export function ToggleAldeiaTable({ aldeias, setExpandedAldeias }: ToggleAldeiaTableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [toggling, setToggling] = useState<Set<string>>(new Set());

  const toggleAldeia = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTogglePatrocinio = async (id: string, current: boolean) => {
    setToggling((prev) => new Set([...prev, id]));
    try {
      const res = await fetch(`/api/superadmin/aldeias/${id}/toggle-patrocinio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !current }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        alert(err?.error || "Erro ao alterar patrocínio da aldeia");
      }
    } finally {
      setToggling((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  if (!aldeias || aldeias.length === 0) {
    return (
      <Card className="p-6 border-dashed">
        <CardContent className="flex flex-col items-center justify-center py-16">
          <ChevronDown className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-xl font-semibold mb-2">Sem organizações</h3>
          <p className="text-muted-foreground text-center max-w-sm mb-6">
            Crie a primeira organização para começar a gerir aldeias, escolas e associações.
          </p>
          <Button onClick={() => {}}>Nova Aldeia</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      <CardContent className="space-y-4">
        <h3 className="font-semibold">Gestão de Aldeias</h3>

        <div className="flex flex-col gap-2">
          {aldeias.map((al) => {
            const isToggling = toggling.has(al.id);
            return (
              <div key={al.id} className="flex items-center justify-between p-3 rounded-lg border hover:bg-accent/50 transition-colors">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-semibold truncate">{al.nome}</h3>
                    <p className="text-sm text-muted-foreground truncate">
                      {al.tipoOrganizacao ?? ""}
                      {al.email ? ` • ${al.email}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Patrocínio: {al.patrocinioEnabled ? "Habilitado" : "Desativado"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Switch
                    checked={al.patrocinioEnabled === true}
                    onCheckedChange={(checked) => void handleTogglePatrocinio(al.id, Boolean(al.patrocinioEnabled))}
                    disabled={isToggling}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
