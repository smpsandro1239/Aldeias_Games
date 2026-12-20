"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { toast } from "sonner";
import { Upload, X, ChevronLeft, Loader2, AlertCircle, Image as ImageIcon } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface PatrocinadorJogo {
  id: string;
  nome: string;
  categoria?: string;
  posicao?: string;
  estado?: string;
  valorPagoCents: number;
  feeCents: number;
  feePaga?: boolean;
  feeReferencia?: string;
  feePagaAt?: string;
  logoUrl?: string;
  websiteUrl?: string;
  dataInicio?: string;
  dataFim?: string;
  descricao?: string;
}

interface GameDetail {
  jogo: { id: string; nome: string; estado: string };
  evento: { aldeia: { id: string; nome: string; patrocinioEnabled: boolean } };
  patrocinios: PatrocinadorJogo[];
}

export default function GamePatrocinioPage() {
  const { id: jogoId } = useParams<{ id: string }>();
  const router = useRouter();
  const [gameDetail, setGameDetail] = useState<GameDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sponsors, setSponsors] = useState<PatrocinadorJogo[]>([]);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Form state
  const [formInitialDate] = useState(() => Date.now());
  const [form, setForm] = useState({
    nome: "",
    categoria: "RESTAURACAO",
    url: "",
    valorPagoCents: "",
    posicao: "TOPO",
    dataInicio: new Date(formInitialDate).toISOString().split("T")[0],
    dataFim: new Date(formInitialDate + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    descricao: "",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Libertar URLs temporários do preview quando o ficheiro muda ou a página desmonta.
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // Fetch game detail on mount
  useEffect(() => {
    const fetchDetail = async () => {
      try {
        const res = await fetch(`/api/admin/jogos/${jogoId}/patrocinio/detalhe`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(typeof data.error === "string" ? data.error : "Não foi possível carregar os patrocínios.");
        }
        setGameDetail(data);
        setSponsors(data.patrocinios || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro desconhecido");
      } finally {
        setLoading(false);
      }
    };
    fetchDetail();
  }, [jogoId]);

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setLogoError("Tipo de ficheiro inválido (use JPG, PNG ou WebP)");
      setLogoFile(null);
      setPreviewUrl(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLogoError("Ficheiro demasiado grande (máx. 5MB)");
      setLogoFile(null);
      setPreviewUrl(null);
      return;
    }
    setLogoFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setLogoError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jogoId) return;

    const formData = new FormData();
    formData.append("nome", form.nome);
    formData.append("categoria", form.categoria);
    formData.append("url", form.url);
    formData.append("valorPagoCents", form.valorPagoCents);
    formData.append("posicao", form.posicao);
    formData.append("dataInicio", form.dataInicio);
    formData.append("dataFim", form.dataFim);
    formData.append("descricao", form.descricao);
    if (logoFile) formData.append("logo", logoFile);

    setCreating(true);
    try {
      const res = await fetch(`/api/jogos/${jogoId}/patrocinio`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fallback = res.status === 409
          ? "Esta posição já está ocupada ou é incompatível com ALL."
          : res.status === 400
            ? "Verifique a categoria, a posição, as datas e o logótipo."
            : "Não foi possível criar o patrocínio. Tente novamente.";
        throw new Error(typeof data.error === "string" ? data.error : fallback);
      }

      toast.success("Patrocinador criado");
      setShowForm(false);
      setForm({
        nome: "",
        categoria: "RESTAURACAO",
        url: "",
        valorPagoCents: "",
        posicao: "TOPO",
        dataInicio: new Date().toISOString().split("T")[0],
        dataFim: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
        descricao: "",
      });
      setLogoFile(null);
      setPreviewUrl(null);
      setLogoError(null);

      // Refresh sponsors
      const res2 = await fetch(`/api/admin/jogos/${jogoId}/patrocinio/detalhe`);
      const detail = await res2.json();
      setSponsors(detail.patrocinios || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar");
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return <div role="status" aria-live="polite" className="p-8 text-center text-muted-foreground"><Loader2 aria-hidden="true" className="h-8 w-8 animate-spin mx-auto" /> A carregar...</div>;
  }

  if (error) {
    return <div role="alert" className="p-8 text-center text-destructive">{error}</div>;
  }

  if (!gameDetail) {
    return <div className="p-8 text-center text-destructive">Jogo não encontrado</div>;
  }

  const { jogo, evento } = gameDetail;
  const aldeia = evento.aldeia;

  return (
    <DashboardShell allowedRoles={["aldeia_admin", "super_admin"]} redirectPath="/admindashboard" panelName="Patrocínios Jogo">
      <div className="p-6">
        <div className="flex items-center justify-between mb-6">
          <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Voltar">
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1 text-center">
            <h2 className="font-serif font-bold text-accent mb-1">Patrocínios do Jogo</h2>
            <p className="text-sm text-muted-foreground">{jogo.nome} — {aldeia.nome}</p>
          </div>
        </div>

        {!aldeia.patrocinioEnabled && (
          <div className="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-2">
            <AlertCircle className="h-5 w-5" />
            <span>Patrocínios desativados para esta aldeia. Ative no painel de Super Admin.</span>
          </div>
        )}

        <div className="space-y-6">
          {/* Create Form */}
          <Card className="p-6">
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Novo Patrocinador</h3>
                <Button
                  variant={showForm ? "outline" : "default"}
                  onClick={() => setShowForm(!showForm)}
                  disabled={!aldeia.patrocinioEnabled}
                  title={!aldeia.patrocinioEnabled ? "Os patrocínios estão desactivados nesta aldeia." : undefined}
                >
                  {showForm ? "Cancelar" : (
                    <>
                      <Upload className="h-4 w-4 mr-2" /> Novo Patrocinador
                    </>
                  )}
                </Button>
              </div>

              {showForm && (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="nome">Nome do Patrocinador</Label>
                      <Input
                        id="nome"
                        placeholder="Ex.: Restaurante A"
                        value={form.nome}
                        onChange={(e) => setForm({ ...form, nome: e.target.value })}
                        required
                        className="w-full"
                      />
                    </div>
                    <div>
                      <Label htmlFor="categoria">Categoria</Label>
                      <Input
                        id="categoria"
                        placeholder="Categoria permitida"
                        value={form.categoria}
                        onChange={(e) => setForm({ ...form, categoria: e.target.value })}
                        required
                        className="w-full"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Categorias permitidas: RESTAURACAO, CAFE_BAR, MERCEARIA, etc.
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="url">URL do Site (opcional)</Label>
                      <Input
                        id="url"
                        type="url"
                        placeholder="https://exemplo.com"
                        value={form.url}
                        onChange={(e) => setForm({ ...form, url: e.target.value })}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <Label htmlFor="posicao">Posição</Label>
                      <Input
                        id="posicao"
                        placeholder="TOPO, RODAPE, LATERAL ou ALL"
                        value={form.posicao}
                        onChange={(e) => setForm({ ...form, posicao: e.target.value })}
                        required
                        className="w-full"
                      />
                    </div>
                    <div>
                      <Label htmlFor="valorPagoCents">Valor Pago (cents)</Label>
                      <Input
                        id="valorPagoCents"
                        type="number"
                        min={500}
                        step={100}
                        value={form.valorPagoCents}
                        onChange={(e) => setForm({ ...form, valorPagoCents: e.target.value })}
                        required
                        className="w-full"
                      />
                      <p className="text-xs text-muted-foreground mt-1">Em cêntimos (ex.: 1500 = €15,00)</p>
                    </div>
                    <div>
                      <Label htmlFor="dataInicio">Data Início</Label>
                      <Input
                        id="dataInicio"
                        type="date"
                        value={form.dataInicio}
                        onChange={(e) => setForm({ ...form, dataInicio: e.target.value })}
                        required
                        className="w-full"
                      />
                    </div>
                    <div>
                      <Label htmlFor="dataFim">Data Fim</Label>
                      <Input
                        id="dataFim"
                        type="date"
                        value={form.dataFim}
                        onChange={(e) => setForm({ ...form, dataFim: e.target.value })}
                        required
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="descricao">Descrição (opcional)</Label>
                    <Input
                      id="descricao"
                      placeholder="Breve descrição"
                      value={form.descricao}
                      onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="logo">Logótipo (obrigatório)</Label>
                    <Input
                      id="logo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleLogoChange}
                      required
                      aria-invalid={Boolean(logoError)}
                      aria-describedby={logoError ? "logo-error" : undefined}
                      className="w-full"
                    />
                    {logoError && <p id="logo-error" role="alert" className="text-sm text-destructive">{logoError}</p>}
                    {previewUrl && (
                      <div className="mt-2 flex items-center gap-4">
                        <img src={previewUrl} alt="Preview" className="h-20 w-20 rounded-md object-contain border" />
                        <span className="text-sm text-muted-foreground">Preview do logótipo</span>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2 pt-4">
                    <Button type="submit" disabled={creating} className="flex-1">
                      {creating ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin mr-2" /> A processar...
                        </>
                      ) : "Criar Patrocinador"}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setShowForm(false)} className="flex-1">
                      Cancelar
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          {/* List */}
          <Card className="p-6">
            <CardContent>
              <h3 className="font-semibold mb-4">Patrocínios Activos</h3>
              {sponsors.length === 0 ? (
                <div className="text-center text-muted-foreground py-8">
                  <ImageIcon className="h-12 w-12 mx-auto mb-4 text-muted-foreground/50" />
                  <p>Sem patrocinadores registados</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableHead>Logótipo</TableHead>
                    <TableHead>Nome</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Posição</TableHead>
                    <TableHead>Valor</TableHead>
                    <TableHead>Fee</TableHead>
                    <TableHead>Fee Paga</TableHead>
                    <TableHead>Período</TableHead>
                  </TableHeader>
                  <TableBody>
                    {sponsors.map((s) => (
                      <TableRow key={s.id} className="hover:bg-muted/50">
                        <TableCell>
                          {s.logoUrl && (
                            <img src={s.logoUrl} alt={s.nome} className="h-12 w-12 object-contain rounded" />
                          )}
                        </TableCell>
                        <TableCell className="font-medium">{s.nome}</TableCell>
                        <TableCell>
                          {s.categoria ? <Badge variant="outline" className="text-xs">{s.categoria}</Badge> : "—"}
                        </TableCell>
                        <TableCell>{s.posicao}</TableCell>
                        <TableCell>{formatCurrency(s.valorPagoCents || 0)}</TableCell>
                        <TableCell>{s.feeCents !== undefined ? formatCurrency(s.feeCents) : "—"}</TableCell>
                        <TableCell>
                          {s.feePaga ? (
                            <Badge variant="default">Sim</Badge>
                          ) : (
                            <Badge variant="outline">Não</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.dataInicio ? new Date(s.dataInicio).toLocaleDateString("pt-PT") : "—"} —{" "}
                          {s.dataFim ? new Date(s.dataFim).toLocaleDateString("pt-PT") : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}