"use client";

import { useState, useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Edit, Trash2, ChevronLeft, ChevronRight } from "lucide-react";

interface PatrocinadorJogo {
  id: string;
  nome: string;
  valorPagoCents: number;
  feeCents: number;
  categoria?: string;
  aldeiaId?: string;
  feePaga?: boolean;
  posicao?: string;
  dataInicio?: string;
  dataFim?: string;
}

interface PatrociniosTableProps {
  patrocinios: PatrocinadorJogo[];
  onToggle?: (id: string) => void;
  requestDelete?: (type: string, id: string) => void;
}

export function PatrociniosTable({
  patrocinios,
  onToggle,
  requestDelete,
}: PatrociniosTableProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const limit = 20;

  const filtered = patrocinios.filter((p) => {
    const term = search.toLowerCase();
    return (
      (p.nome?.toLowerCase().includes(term) ?? false) ||
      (p.categoria?.toLowerCase().includes(term) ?? false)
    );
  });

  const paged = filtered.slice((page - 1) * limit, page * limit);

  const total = filtered.length;

  const formatCurrency = (cents: number) => {
    return new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
    }).format(cents / 100);
  };

  return (
    <Card className="p-6">
      <CardContent className="space-y-4">
        <h3 className="font-semibold">Patrocínios Activos</h3>

        <div className="flex gap-2 mb-3">
          <Input
            placeholder="Pesquisar por nome ou categoria..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1"
          />
        </div>

        <Table>
          <TableHeader>
            <TableHead>Nome</TableHead>
            <TableHead>Categoria</TableHead>
            <TableHead>Valor</TableHead>
            <TableHead>Fee</TableHead>
            <TableHead>Fee Paga</TableHead>
            <TableHead>Ações</TableHead>
          </TableHeader>
          <TableBody>
            {paged.map((p) => (
              <TableRow key={p.id} className="hover:bg-muted/50">
                <TableCell>{p.nome ?? "—"}</TableCell>
                <TableCell>
                  {p.categoria ? (
                    <Badge variant="outline" className="text-xs">
                      {p.categoria}
                    </Badge>
                  ) : "—"}
                </TableCell>
                <TableCell>
                  {formatCurrency(p.valorPagoCents || 0)}
                </TableCell>
                <TableCell>
                  {p.feeCents !== undefined ? formatCurrency(p.feeCents) : "—"}
                </TableCell>
                <TableCell>
                  {p.feePaga ? (
                    <Badge variant="default">Sim</Badge>
                  ) : (
                    <Badge variant="outline">Não</Badge>
                  )}
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onToggle?.(p.id)}
                    title="Marcar fee paga"
                    aria-label="Marcar fee paga"
                  >
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive"
                    onClick={() => requestDelete?.("patrocinio", p.id)}
                    title="Eliminar"
                    aria-label="Eliminar"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {paged.length === 0 && total === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="p-8 text-center text-muted-foreground">
                  Sem patrocinadores encontrados
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <div className="flex justify-between items-center">
          <p className="text-sm text-muted-foreground">
            {paged.length} de {total} patrocinadores
          </p>
          {total > limit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
          {total > page * limit && (
            <Button variant="ghost" size="icon" aria-label="Next page" onClick={() => setPage(page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}