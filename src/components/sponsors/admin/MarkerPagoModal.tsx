"use client";

import { useState } from "react";
import { z } from "zod";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { Edit, X } from "lucide-react";
import { toast } from "sonner";

interface MarkerPagoModalProps {
  patrocinios: { id: string; nome: string; valorPagoCents: number }[];
  onMarcarPago: (id: string, data: { referencia: string; dataPagamento: string }) => void | Promise<void>;
  onClose?: () => void;
}

export function MarkerPagoModal({
  patrocinios,
  onMarcarPago,
  onClose,
}: MarkerPagoModalProps) {
  const [open, setOpen] = useState(false);
  const [selectedPatrocinio, setSelectedPatrocinio] = useState<string | null>(null);
  const [referencia, setReferencia] = useState("");
  const [dataPagamento, setDataPagamento] = useState(new Date().toISOString().slice(0, 16));
  const [loading, setLoading] = useState(false);

  const schema = z.object({
    referencia: z.string().trim().min(3).max(120),
    dataPagamento: z.string().refine((val) => {
      const dt = new Date(val);
      return !isNaN(dt.getTime());
    }, "Data inválida"),
  });

  const handleOpen = (id: string) => {
    setSelectedPatrocinio(id);
    setReferencia("");
    setDataPagamento(new Date().toISOString().slice(0, 16));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatrocinio) return;

    const parsed = schema.safeParse({ referencia, dataPagamento });
    if (!parsed.success) {
      toast.error("Dados inválidos");
      return;
    }

    setLoading(true);
    try {
      await onMarcarPago(selectedPatrocinio, parsed.data);
      toast.success("Fee marcada como paga");
      setOpen(false);
      setSelectedPatrocinio(null);
    } catch (err) {
      toast.error("Erro ao marcar fee");
    } finally {
      setLoading(false);
    }
  };

  const selected = patrocinios.find((p) => p.id === selectedPatrocinio);

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="h-5 w-5 text-primary" />
              Marcar Fee como Paga
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {selected && (
              <div className="p-3 rounded-lg bg-muted/50 border">
                <p className="font-medium">{selected.nome}</p>
                <p className="text-sm text-muted-foreground">
                  Valor: {(
                    (selected.valorPagoCents || 0) / 100
                  ).toLocaleString("pt-PT", { style: "currency", currency: "EUR" })}
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="referencia">Referência da Transferência</Label>
              <Input
                id="referencia"
                placeholder="TRF-123456"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dataPagamento">Data do Pagamento</Label>
              <Input
                id="dataPagamento"
                type="datetime-local"
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                required
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                className="flex-1"
                disabled={loading}
              >
                {loading ? "A processar..." : "Confirmar"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setOpen(false);
                  setSelectedPatrocinio(null);
                }}
                className="flex-1"
              >
                Cancelar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}