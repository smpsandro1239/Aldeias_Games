"use client";
import { apiRequest } from '@/lib/api-client';

import { useState, useEffect, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Aldeia {
  id: string;
  nome: string;
}

interface User {
  id: string;
  email: string;
  nome: string;
  telefone?: string;
  role: string;
  notificacoesEmail: boolean;
  ultimoLogin?: string;
  aldeia?: {
    id: string;
    nome: string;
  };
  aldeiasPermitidas?: {
    aldeias: Array<{
      id: string;
      nome: string;
      dataAdicao: string;
    }>;
  };
  estatisticas?: {
    totalParticipacoes: number;
    totalGasto: number;
    totalVitorias: number;
  };
}

interface ProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User | null;
  onUpdate: (data: { nome?: string; telefone?: string; notificacoesEmail?: boolean; aldeiaId?: string; aldeiasPermitidas?: Array<{ id: string; nome: string }> }) => Promise<void>;
}

// Hook customizado para gerenciar aldeias permitidas
function useAldeiasPermitidas(user: User, onUpdate: ProfileModalProps['onUpdate']) {
  const [aldeias, setAldeias] = useState<Aldeia[]>([]);
  const [selectedAldeia, setSelectedAldeia] = useState("");
  const [loading, setLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  const permittedAldeias = user.aldeiasPermitidas?.aldeias || [];

  const fetchAldeias = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    try {
      const res = await fetch("/api/aldeias", { signal });
      if (signal?.aborted) return;
      if (!res.ok) throw new Error("Erro ao carregar aldeias");
      const data = await res.json();
      const items = data.aldeias || data.data || [];
      if (Array.isArray(items) && items.length > 0) {
        const aldeiaIds = permittedAldeias.map((a) => a.id);
        if (user.aldeia) aldeiaIds.push(user.aldeia.id);
        const filtered = (items as Aldeia[]).filter((a) => !aldeiaIds.includes(a.id));
        if (!signal?.aborted) setAldeias(filtered);
      }
    } catch (error) {
      if (!signal?.aborted) console.error("Erro ao carregar aldeias:", error);
    }
  }, [user, permittedAldeias]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => fetchAldeias(controller.signal));
    return () => controller.abort();
  }, [fetchAldeias]);

  const handleAddAldeia = useCallback(async () => {
    if (!selectedAldeia) return;
    const aldeia = aldeias.find((a) => a.id === selectedAldeia);
    if (!aldeia) return;

    setLoading(true);
    try {
      const newPermitted = [...permittedAldeias, aldeia];
      await onUpdate({ aldeiasPermitidas: newPermitted });
      setSelectedAldeia("");
      setShowAddForm(false);
      toast.success(`Aldeia "${aldeia.nome}" adicionada`);
    } catch (error) {
      toast.error("Erro ao adicionar aldeia");
    } finally {
      setLoading(false);
    }
  }, [selectedAldeia, aldeias, permittedAldeias, onUpdate]);

  const handleRemoveAldeia = useCallback(async (aldeiaId: string, aldeiaNome: string) => {
    setLoading(true);
    try {
      const newPermitted = permittedAldeias.filter((a) => a.id !== aldeiaId);
      await onUpdate({ aldeiasPermitidas: newPermitted });
      toast.success(`Aldeia "${aldeiaNome}" removida`);
    } catch (error) {
      toast.error("Erro ao remover aldeia");
    } finally {
      setLoading(false);
    }
  }, [permittedAldeias, onUpdate]);

  return {
    aldeias,
    selectedAldeia,
    setSelectedAldeia,
    loading,
    showAddForm,
    setShowAddForm,
    permittedAldeias,
    handleAddAldeia,
    handleRemoveAldeia,
  };
}

function AldeiasPermitidasSection({
  user,
  onUpdate
}: {
  user: User;
  onUpdate: ProfileModalProps['onUpdate'];
}) {
  const {
    aldeias,
    selectedAldeia,
    setSelectedAldeia,
    loading,
    showAddForm,
    setShowAddForm,
    permittedAldeias,
    handleAddAldeia,
    handleRemoveAldeia,
  } = useAldeiasPermitidas(user, onUpdate);

  return (
    <div className="space-y-3">
      {permittedAldeias.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Aldeias que pode visualizar:</p>
          <div className="flex flex-wrap gap-2">
            {permittedAldeias.map((aldeia) => (
              <div
                key={aldeia.id}
                className="flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm"
              >
                <span>{aldeia.nome}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveAldeia(aldeia.id, aldeia.nome)}
                  className="text-muted-foreground hover:text-destructive"
                  disabled={loading}
                  aria-label={`Remover aldeia ${aldeia.nome}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          {permittedAldeias.some((a) => a.dataAdicao) && (
            <p className="text-xs text-muted-foreground">
              Data de adição:{" "}
              {new Date(
                permittedAldeias.find((a) => a.dataAdicao)?.dataAdicao || ""
              ).toLocaleDateString("pt-PT")}
            </p>
          )}
        </div>
      )}

      {aldeias.length > 0 && !showAddForm && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowAddForm(true)}
        >
          + Adicionar Aldeia
        </Button>
      )}

      {showAddForm && aldeias.length > 0 && (
        <div className="flex gap-2">
          <Select value={selectedAldeia} onValueChange={setSelectedAldeia}>
            <SelectTrigger className="flex-1">
              <SelectValue placeholder="Selecione uma aldeia" />
            </SelectTrigger>
            <SelectContent>
              {aldeias.map((aldeia) => (
                <SelectItem key={aldeia.id} value={aldeia.id}>
                  {aldeia.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            onClick={handleAddAldeia}
            disabled={!selectedAldeia || loading}
          >
            Adicionar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setShowAddForm(false);
              setSelectedAldeia("");
            }}
          >
            Cancelar
          </Button>
        </div>
      )}

      {aldeias.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Não existem mais aldeias disponíveis para adicionar.
        </p>
      )}
    </div>
  );
}

export function ProfileModal({ open, onOpenChange, user, onUpdate }: ProfileModalProps) {
  const [formData, setFormData] = useState({
    nome: "",
    telefone: "",
    notificacoesEmail: true,
  });
  const [loading, setLoading] = useState(false);
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [passwordData, setPasswordData] = useState({
    atual: "",
    nova: "",
    confirmacao: "",
  });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [passwordLoading, setPasswordLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active && user) {
        setFormData({
          nome: user.nome || "",
          telefone: user.telefone || "",
          notificacoesEmail: user.notificacoesEmail ?? true,
        });
      }
    });
    return () => { active = false; };
  }, [user, open]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await onUpdate(formData);
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  }, [formData, onUpdate, onOpenChange]);

  const handlePasswordChange = useCallback(async () => {
    const errors: Record<string, string> = {};

    if (!passwordData.atual) {
      errors.atual = "Palavra-passe atual é obrigatória";
    }
    if (!passwordData.nova) {
      errors.nova = "Nova palavra-passe é obrigatória";
    }
    if (passwordData.nova.length < 8) {
      errors.nova = "Palavra-passe deve ter pelo menos 8 caracteres";
    }
    if (passwordData.nova !== passwordData.confirmacao) {
      errors.confirmacao = "As palavras-passe não coincidem";
    }

    if (Object.keys(errors).length > 0) {
      setPasswordErrors(errors);
      return;
    }

    setPasswordLoading(true);
    try {
      const res = await apiRequest("/api/users/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          passwordAtual: passwordData.atual,
          novaPassword: passwordData.nova,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Erro ao alterar palavra-passe");
        return;
      }

      toast.success("Palavra-passe alterada com sucesso");
      setShowPasswordChange(false);
      setPasswordData({ atual: "", nova: "", confirmacao: "" });
    } catch (error) {
      toast.error("Erro ao alterar palavra-passe");
    } finally {
      setPasswordLoading(false);
    }
  }, [passwordData]);

  if (!user) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto" aria-describedby="profile-modal-description">
        <DialogHeader>
          <DialogTitle>Perfil do Utilizador</DialogTitle>
          <DialogDescription id="profile-modal-description">
            Veja e edite as suas informações de perfil.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            {/* Informações básicas */}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" value={user.email} disabled aria-describedby="email-disabled" />
              <p id="email-disabled" className="text-xs text-muted-foreground">Email não pode ser alterado</p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="nome">Nome</Label>
              <Input
                id="nome"
                value={formData.nome}
                onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                required
                aria-describedby="nome-error"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="telefone">Telefone</Label>
              <Input
                id="telefone"
                value={formData.telefone}
                onChange={(e) => setFormData({ ...formData, telefone: e.target.value })}
                placeholder="+351 9XX XXX XXX"
                aria-describedby="telefone-error"
              />
            </div>

            {/* Notificações */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label htmlFor="notificacoes">Notificações por Email</Label>
                <p className="text-sm text-muted-foreground">
                  Receber notificações sobre sorteios e prémios
                </p>
              </div>
              <Switch
                id="notificacoes"
                checked={formData.notificacoesEmail}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, notificacoesEmail: checked })
                }
                aria-describedby="notificacoes-description"
              />
              <p id="notificacoes-description" className="sr-only">Ativar ou desativar notificações por email</p>
            </div>

            {/* Aldeia Atual */}
            {user.aldeia && (
              <div className="rounded-lg border p-4 space-y-3">
                <h4 className="font-medium">A Minha Aldeia</h4>
                <p className="text-sm text-muted-foreground">
                  Aldeia associada: <strong>{user.aldeia.nome}</strong>
                </p>
              </div>
            )}

            {/* Aldeias Permitidas */}
            <div className="rounded-lg border p-4 space-y-3">
              <h4 className="font-medium">Outras Aldeias Disponíveis</h4>
              <p className="text-sm text-muted-foreground">
                Selecione outras aldeias que deseja poder visualizar e participar nos jogos.
              </p>
              <AldeiasPermitidasSection
                user={user}
                onUpdate={onUpdate}
              />
            </div>

            {/* Alterar Password */}
            {!showPasswordChange ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowPasswordChange(true)}
              >
                Alterar Password
              </Button>
            ) : (
              <div className="rounded-lg border p-4 space-y-4">
                <h4 className="font-medium">Alterar Password</h4>

                <div className="grid gap-2">
                  <Label htmlFor="passwordAtual">Password Atual</Label>
                  <Input
                    id="passwordAtual"
                    type="password"
                    value={passwordData.atual}
                    onChange={(e) => {
                      setPasswordData({ ...passwordData, atual: e.target.value });
                      if (passwordErrors.atual) setPasswordErrors({ ...passwordErrors, atual: "" });
                    }}
                    aria-describedby={passwordErrors.atual ? "password-atual-error" : "password-atual-description"}
                  />
                  <p id="password-atual-description" className="sr-only">Insira a sua palavra-passe atual</p>
                  {passwordErrors.atual && <p id="password-atual-error" className="text-sm text-destructive" role="alert">{passwordErrors.atual}</p>}
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="novaPassword">Nova Password</Label>
                  <Input
                    id="novaPassword"
                    type="password"
                    value={passwordData.nova}
                    onChange={(e) => {
                      setPasswordData({ ...passwordData, nova: e.target.value });
                      if (passwordErrors.nova) setPasswordErrors({ ...passwordErrors, nova: "" });
                    }}
                    aria-describedby={passwordErrors.nova ? "password-nova-error" : "password-nova-description"}
                  />
                  <p id="password-nova-description" className="sr-only">Insira a sua nova palavra-passe (mínimo 8 caracteres)</p>
                  {passwordErrors.nova && <p id="password-nova-error" className="text-sm text-destructive" role="alert">{passwordErrors.nova}</p>}
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="confirmPassword">Confirmar Palavra-passe</Label>
                  <Input
                    id="confirmPassword"
                    type="password"
                    value={passwordData.confirmacao}
                    onChange={(e) => {
                      setPasswordData({ ...passwordData, confirmacao: e.target.value });
                      if (passwordErrors.confirmacao) setPasswordErrors({ ...passwordErrors, confirmacao: "" });
                    }}
                    aria-describedby={passwordErrors.confirmacao ? "password-confirm-error" : "password-confirm-description"}
                  />
                  <p id="password-confirm-description" className="sr-only">Confirme a sua nova palavra-passe</p>
                  {passwordErrors.confirmacao && <p id="password-confirm-error" className="text-sm text-destructive" role="alert">{passwordErrors.confirmacao}</p>}
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowPasswordChange(false);
                      setPasswordData({ atual: "", nova: "", confirmacao: "" });
                      setPasswordErrors({});
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onClick={handlePasswordChange}
                    disabled={passwordLoading}
                  >
                    {passwordLoading ? "A guardar..." : "Guardar Palavra-passe"}
                  </Button>
                </div>
              </div>
            )}

            {/* Estatísticas */}
            {user.estatisticas && (
              <div className="rounded-lg border p-4 space-y-3">
                <h4 className="font-medium">Estatísticas</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
                  <div>
                    <p className="text-2xl font-bold">{user.estatisticas.totalParticipacoes}</p>
                    <p className="text-xs text-muted-foreground">Participações</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{user.estatisticas.totalGasto.toFixed(2)}€</p>
                    <p className="text-xs text-muted-foreground">Total Gasto</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{user.estatisticas.totalVitorias}</p>
                    <p className="text-xs text-muted-foreground">Vitórias</p>
                  </div>
                </div>
              </div>
            )}

            {/* Último login */}
            {user.ultimoLogin && (
              <p className="text-sm text-muted-foreground">
                Último login: {formatDate(user.ultimoLogin)}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "A guardar..." : "Guardar Alterações"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}