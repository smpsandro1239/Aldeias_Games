"use client";

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

interface PatrocinadorHistorico {
  id: string;
  nome: string;
  feePaga?: boolean;
  feeReferencia?: string;
  dataPagamento?: string;
  valorPagoCents?: number;
}

interface HistoricoFeesCardProps {
  patrocinadores: PatrocinadorHistorico[];
  requestDelete?: (type: string, id: string) => void;
}

export function HistoricoFeesCard({ patrocinadores, requestDelete }: HistoricoFeesCardProps) {
  const [feeRows, setFeeRows] = useState<
    { id: string; nome: string; referencia: string; data: string; valor: string }[]
  >([]);

  useEffect(() => {
    const rows = (patrocinadores || [])
      .filter((p) => p.feePaga)
      .map((p) => ({
        id: p.id,
        nome: p.nome,
        referencia: p.feeReferencia ?? "",
        data: p.dataPagamento ? new Date(p.dataPagamento).toLocaleString("pt-PT") : "",
        valor: new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format((p.valorPagoCents ?? 0) / 100),
      }));
    setFeeRows(rows);
  }, [patrocinadores]);

  return (
    <Card className="p-6">
      <CardContent className="space-y-4">
        <h3 className="font-semibold">Histórico de Fees</h3>
        <p className="text-sm text-muted-foreground">
          Lista de patrocinadores com fee já paga.
        </p>

        {feeRows.length === 0 ? (
          <p className="text-center text-muted-foreground py-8">
            Sem pagamentos de fee registados
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableHead>Nome</TableHead>
              <TableHead>Referência</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Valor</TableHead>
            </TableHeader>
            <TableBody>
              {feeRows.map((row) => (
                <TableRow key={row.id} className="hover:bg-muted/50">
                  <TableCell>{row.nome}</TableCell>
                  <TableCell>{row.referencia || "—"}</TableCell>
                  <TableCell>{row.data || "—"}</TableCell>
                  <TableCell>{row.valor}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}