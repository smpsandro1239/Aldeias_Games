"use client";

import { useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface ConfigGlobalCardProps {
  config?: { feePercentagem?: number; feeMinimoCents?: number };
  onConfigChange: (partial: { feePercentagem?: number; feeMinimoCents?: number }) => void;
}

export function ConfigGlobalCard({ config, onConfigChange }: ConfigGlobalCardProps) {
  const [feePercentagem, setFeePercentagem] = useState(config?.feePercentagem ?? 15);
  const [feeMinimoCents, setFeeMinimoCents] = useState(config?.feeMinimoCents ?? 1000);
  const [saved, setSaved] = useState(false);

  const schema = z.object({
    feePercentagem: z.number().gt(0).lte(50),
    feeMinimoCents: z.number().int().nonnegative(),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse({ feePercentagem, feeMinimoCents });
    if (!parsed.success) return;
    onConfigChange({ feePercentagem, feeMinimoCents });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <Card className="p-6">
      <CardContent className="space-y-4">
        <h3 className="font-semibold">Configuração Global</h3>
        <p className="text-sm text-muted-foreground">
          Configura a taxa de fee aplicada a todos os patrocinadores registados.
        </p>

        {saved && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-emerald-500/10 text-emerald-700 text-xs">
            ✔ Guardado com sucesso
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="feePercentagem">Taxa de Fee (%)</Label>
            <Input
              id="feePercentagem"
              type="number"
              min={0}
              max={50}
              step={1}
              value={feePercentagem}
              onChange={(e) => setFeePercentagem(Math.max(1, Math.min(50, Number(e.target.value) || 15)))}
              className="w-full"
            />
            <p className="text-xs text-muted-foreground">
              Percentagem aplicada ao valor do patrocínio. Exemplo: 15% = €15 fee em €100.
            </p>
          </div>

          <div className="space-y-1">
            <Label htmlFor="feeMinimoCents">Fee Mínima (cents)</Label>
            <Input
              id="feeMinimoCents"
              type="number"
              min={0}
              step={100}
              value={feeMinimoCents}
              onChange={(e) => setFeeMinimoCents(Math.max(0, Number(e.target.value) || 1000))}
              className="w-full"
            />
            <p className="text-xs text-muted-foreground">
              Valor mínimo da fee em cêntimos (ex.: 1000 = €10).
            </p>
          </div>

          <Button type="submit" className="w-full">
            Guardar Configuração
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}