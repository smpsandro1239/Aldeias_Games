"use client";
import { apiRequest } from '@/lib/api-client';

import { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { 
  Wallet, 
  Plus, 
  CreditCard, 
  Smartphone, 
  ArrowRight,
  Check,
  Loader2,
  Info,
  Sparkles,
  Banknote
} from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { toCents } from '@/lib/money';

interface WalletBalanceProps {
  token: string;
  className?: string;
  showAddButton?: boolean;
  compact?: boolean;
}

interface Transaction {
  id: string;
  valor: number;
  tipo: string;
  descricao?: string;
  createdAt: string;
}

export function WalletBalance({ token, className = "", showAddButton = true, compact = false }: WalletBalanceProps) {
  const [saldo, setSaldo] = useState(0);
  const [loading, setLoading] = useState(true);
  const [addBalanceOpen, setAddBalanceOpen] = useState(false);

  const fetchWallet = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiRequest("/api/wallet", { signal });
      if (signal?.aborted) return;
      if (res.ok) {
        const data = await res.json();
        if (!signal?.aborted) setSaldo(data.saldo || 0);
      }
    } catch (error) {
      if (!signal?.aborted) console.error("Error fetching wallet:", error);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => fetchWallet(controller.signal));
    return () => controller.abort();
  }, [fetchWallet]);

  if (loading) {
    return (
      <div className={`bg-gradient-to-br from-surface-container to-surface-container-low rounded-2xl p-4 border border-primary/20 ${className}`}>
        <div className="animate-pulse">
          <div className="h-4 w-20 bg-surface-container-low rounded mb-2" />
          <div className="h-8 w-24 bg-surface-container-low rounded" />
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className={`flex items-center gap-3 ${className}`}>
        <div className="p-2 bg-primary/20 rounded-xl">
          <Wallet className="h-5 w-5 text-primary" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Saldo</p>
          <p className="font-bold text-foreground">{formatCurrency(saldo)}</p>
        </div>
        {showAddButton && (
          <button
            onClick={() => setAddBalanceOpen(true)}
            className="ml-auto p-2 bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-4 w-4 text-primary-foreground" />
          </button>
        )}
        <AddBalanceModal
          open={addBalanceOpen}
          onOpenChange={setAddBalanceOpen}
          onSuccess={() => {
            fetchWallet();
            setAddBalanceOpen(false);
          }}
          token={token}
        />
      </div>
    );
  }

  return (
    <>
      <div className={`bg-gradient-to-br from-surface-container to-surface-container-low rounded-2xl p-5 border border-primary/20 relative overflow-hidden ${className}`}>
        {/* Background decoration */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-3xl" />
        
        <div className="relative">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-primary/20 rounded-xl">
                <Wallet className="h-5 w-5 text-primary" />
              </div>
              <span className="text-sm text-muted-foreground">Saldo Aldeias</span>
            </div>
            <Badge variant="outline" className="bg-primary/10 text-secondary border-secondary/30">
              <Sparkles className="h-3 w-3 mr-1" />
              5% Cashback
            </Badge>
          </div>
          
          <p className="text-3xl font-bold text-foreground mb-1 font-serif italic">
            {formatCurrency(saldo)}
          </p>
          
          <p className="text-xs text-muted-foreground/60 mb-4">
            Cashback de 5% em todas as compras
          </p>
          
          {showAddButton && (
            <Button
              onClick={() => setAddBalanceOpen(true)}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
            >
              <Plus className="h-4 w-4 mr-2" />
              Adicionar Saldo
            </Button>
          )}
        </div>
      </div>

      <AddBalanceModal
        open={addBalanceOpen}
        onOpenChange={setAddBalanceOpen}
        onSuccess={() => {
          fetchWallet();
          setAddBalanceOpen(false);
        }}
        token={token}
      />
    </>
  );
}

interface AddBalanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  token: string;
}

export function AddBalanceModal({ open, onOpenChange, onSuccess, token }: AddBalanceModalProps) {
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"amount" | "method" | "processing" | "success">("amount");
  const [pendingConfirmation, setPendingConfirmation] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<"mbway" | "stripe" | "transferencia">("mbway");
  const stripeIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const mbwayIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const transferenciaIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const quickAmounts = [5, 10, 20, 50];

  const handleQuickSelect = (value: number) => {
    setAmount(value.toString());
  };

  const handleContinue = () => {
    setPendingConfirmation(false);
    const numAmount = parseFloat(amount);
    if (!numAmount || numAmount < 1) {
      toast.error("Valor mínimo de €1");
      return;
    }
    setStep("method");
  };

  const handlePayment = async () => {
    setLoading(true);
    setStep("processing");

    try {
      if (selectedMethod === "stripe") {
        const fingerprint = `wallet-topup:${amount.trim()}`;
        if (stripeIdempotencyRef.current?.fingerprint !== fingerprint) {
          stripeIdempotencyRef.current = { fingerprint, key: globalThis.crypto.randomUUID() };
        }
        const res = await apiRequest("/api/pagamentos/stripe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": stripeIdempotencyRef.current.key,
          },
          body: JSON.stringify({
            valor: parseFloat(amount),
            descricao: "Carregamento de saldo",
            metadata: { tipo: "carregamento_saldo" },
          }),
        });

        const data = await res.json();

        if (!res.ok) {
          toast.error(data.error || "Erro ao processar pagamento");
          setStep("method");
          setLoading(false);
          return;
        }

        if (data.data?.url) {
          window.location.href = data.data.url;
          return;
        }

        toast.error("Erro: URL de pagamento não disponível");
        setStep("method");
      } else if (selectedMethod === "mbway") {
        // Obter telefone do utilizador logado
        let telefone = "";
        try {
          const userStr = localStorage.getItem("user");
          if (userStr) {
            const userData = JSON.parse(userStr);
            telefone = userData.telefone || "";
          }
        } catch (e) {
          console.error("Erro ao obter dados do utilizador:", e);
        }

        if (!telefone) {
          toast.error("Precisa de ter um telefone associado à sua conta para MBWay");
          setStep("method");
          setLoading(false);
          return;
        }

        const amountCents = toCents(parseFloat(amount));
        const fingerprint = `wallet-mbway:${amountCents}:${telefone.replace(/\D/g, "")}`;
        if (mbwayIdempotencyRef.current?.fingerprint !== fingerprint) {
          mbwayIdempotencyRef.current = {
            fingerprint,
            key: globalThis.crypto.randomUUID(),
          };
        }

        const res = await apiRequest("/api/pagamentos/mbway", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": mbwayIdempotencyRef.current!.key,
          },
          body: JSON.stringify({
            telefone: telefone,
            valor: parseFloat(amount),
            descricao: "Carregamento de saldo",
            tipo: "carregamento_saldo",
          }),
        });

        const data = await res.json();

        if (!res.ok) {
          toast.error(data.error || "Erro ao processar pagamento");
          setStep("method");
          setLoading(false);
          return;
        }

        if (data.data?.reconciliationRequired) {
          toast.warning("O pedido MB WAY ficou pendente para reconciliação. Não repita o pagamento.");
        } else {
          toast.success("Pagamento MB WAY enviado! Confirme no seu telemóvel.");
        }
        setStep("method");
      } else {
        // Pedido manual: o saldo só é creditado após confirmação administrativa.
        const amountCents = toCents(parseFloat(amount));
        const fingerprint = `wallet-manual-topup:${amountCents}:${selectedMethod}`;
        if (transferenciaIdempotencyRef.current?.fingerprint !== fingerprint) {
          transferenciaIdempotencyRef.current = {
            fingerprint,
            key: globalThis.crypto.randomUUID(),
          };
        }
        const res = await apiRequest("/api/wallet/carregar", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": transferenciaIdempotencyRef.current!.key,
          },
          body: JSON.stringify({
            valor: amountCents / 100,
            metodoCarregamento: selectedMethod,
            metodoPagamento: selectedMethod,
          }),
        });

        if (res.ok) {
          transferenciaIdempotencyRef.current = null;
          setPendingConfirmation(true);
          setStep("success");
          setTimeout(() => {
            onSuccess();
            setStep("amount");
            setAmount("");
          }, 2000);
        } else {
          const data = await res.json();
          toast.error(data.error || "Erro ao processar pagamento");
          setStep("method");
        }
      }
    } catch (error) {
      console.error("Payment error:", error);
      toast.error("Erro ao processar pagamento");
      setStep("method");
    } finally {
      setLoading(false);
    }
  };

  const renderContent = () => {
    switch (step) {
      case "amount":
        return (
          <div className="space-y-6">
            <div className="text-center mb-6">
              <h3 className="text-xl font-bold text-foreground mb-2">Adicionar Saldo</h3>
              <p className="text-sm text-muted-foreground">
                Escolhe o valor que pretendes adicionar à tua carteira
              </p>
            </div>

            {/* Quick amounts */}
            <div className="grid grid-cols-4 gap-2">
              {quickAmounts.map((value) => (
                <button
                  key={value}
                  onClick={() => handleQuickSelect(value)}
                  className={`py-3 rounded-xl font-bold transition-all ${
                    amount === value.toString()
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-container-low text-foreground hover:bg-muted/30"
                  }`}
                >
                  €{value}
                </button>
              ))}
            </div>

            {/* Custom amount */}
            <div className="space-y-2">
              <Label htmlFor="amount" className="text-xs text-muted-foreground uppercase tracking-wider">
                Ou introduce um valor
              </Label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-primary font-bold text-xl">
                  €
                </span>
                <Input
                  id="amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="pl-10 bg-surface-container-low border-outline-variant/30 text-foreground text-xl font-bold text-center"
                />
              </div>
            </div>

            {/* Info */}
            <div className="flex items-start gap-3 p-3 bg-secondary/10 rounded-xl">
              <Info className="h-4 w-4 text-secondary mt-0.5 flex-shrink-0" />
              <p className="text-xs text-secondary">
                Recebes 5% de cashback em todas as compras. O saldo nunca expira.
              </p>
            </div>

            <Button
              onClick={handleContinue}
              disabled={!amount || parseFloat(amount) < 1}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
            >
              Continuar
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        );

      case "method":
        return (
          <div className="space-y-6">
            <div className="text-center mb-6">
              <h3 className="text-xl font-bold text-foreground mb-2">Método de Pagamento</h3>
              <p className="text-sm text-muted-foreground">
                Escolhe como pretendes pagar {formatCurrency(parseFloat(amount) || 0)}
              </p>
            </div>

            <div className="space-y-3">
              <PaymentMethodOption
                icon={Smartphone}
                title="MBWay"
                description="Pagamento instantâneo via telemóvel"
                selected={selectedMethod === "mbway"}
                onClick={() => setSelectedMethod("mbway")}
              />
              <PaymentMethodOption
                icon={CreditCard}
                title="Cartão de Crédito/Débito"
                description="Visa, Mastercard, American Express"
                selected={selectedMethod === "stripe"}
                onClick={() => setSelectedMethod("stripe")}
              />
              <PaymentMethodOption
                icon={Banknote}
                title="Transferência Bancária"
                description="Processamento em 1-2 dias úteis"
                selected={selectedMethod === "transferencia"}
                onClick={() => setSelectedMethod("transferencia")}
              />
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => setStep("amount")}
                className="flex-1 border-primary/30 text-primary"
              >
                Voltar
              </Button>
              <Button
                onClick={handlePayment}
                className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
              >
                Pagar {formatCurrency(parseFloat(amount) || 0)}
              </Button>
            </div>
          </div>
        );

      case "processing":
        return (
          <div className="py-8 text-center">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              className="mx-auto mb-6 w-16 h-16"
            >
              <Loader2 className="w-16 h-16 text-primary" />
            </motion.div>
            <h3 className="text-xl font-bold text-foreground mb-2">A processar pagamento...</h3>
            <p className="text-sm text-muted-foreground">
              Por favor espera, não feches esta janela
            </p>
          </div>
        );

      case "success":
        return (
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="py-8 text-center"
          >
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", damping: 10 }}
              className="mx-auto mb-6 w-16 h-16 bg-primary/20 rounded-full flex items-center justify-center"
            >
              <Check className="w-8 h-8 text-primary" />
            </motion.div>
            <h3 className="text-xl font-bold text-foreground mb-2">
              {pendingConfirmation ? "Pedido registado" : "Pagamento concluído!"}
            </h3>
            <p className="text-sm text-muted-foreground">
              {pendingConfirmation
                ? "O saldo será creditado após confirmação administrativa da transferência."
                : "O saldo foi adicionado à tua carteira."}
            </p>
          </motion.div>
        );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-surface-container border-primary/20 p-0 overflow-hidden max-w-md">
        <DialogHeader className="p-6 pb-0">
          <DialogTitle className="sr-only">Adicionar Saldo</DialogTitle>
        </DialogHeader>
        {renderContent()}
      </DialogContent>
    </Dialog>
  );
}

interface PaymentMethodOptionProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  selected: boolean;
  onClick: () => void;
}

function PaymentMethodOption({ icon: Icon, title, description, selected, onClick }: PaymentMethodOptionProps) {
  return (
    <button
      onClick={onClick}
      className={`w-full p-4 rounded-xl flex items-center gap-4 transition-all ${
        selected
          ? "bg-primary/20 border-2 border-primary"
          : "bg-surface-container-low border-2 border-transparent hover:border-primary/30"
      }`}
    >
      <div className={`p-3 rounded-xl ${selected ? "bg-primary" : "bg-muted"}`}>
        <Icon className={`h-5 w-5 ${selected ? "text-primary-foreground" : "text-primary"}`} />
      </div>
      <div className="text-left flex-1">
        <p className="font-bold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {selected && (
        <div className="w-6 h-6 bg-primary rounded-full flex items-center justify-center">
          <Check className="w-4 h-4 text-primary-foreground" />
        </div>
      )}
    </button>
  );
}

// Wallet history component
export function WalletHistory({ token }: { token: string }) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchHistory = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiRequest("/api/wallet", { signal });
      if (signal?.aborted) return;
      if (res.ok) {
        const data = await res.json();
        if (!signal?.aborted) setTransactions(data.transacoes || []);
      }
    } catch (error) {
      if (!signal?.aborted) console.error("Error fetching history:", error);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => fetchHistory(controller.signal));
    return () => controller.abort();
  }, [fetchHistory]);

  const getTransactionIcon = (tipo: string) => {
    switch (tipo) {
      case "cashback":
        return <Sparkles className="h-4 w-4 text-secondary" />;
      case "deposito":
      case "carregamento_saldo":
        return <Plus className="h-4 w-4 text-primary" />;
      case "pagamento_jogo":
        return <CreditCard className="h-4 w-4 text-destructive" />;
      case "premio_dinheiro":
        return <Wallet className="h-4 w-4 text-primary" />;
      default:
        return <CreditCard className="h-4 w-4 text-muted-foreground" />;
    }
  };

  const getTransactionColor = (tipo: string) => {
    switch (tipo) {
      case "cashback":
      case "deposito":
      case "carregamento_saldo":
      case "premio_dinheiro":
        return "text-primary";
      case "pagamento_jogo":
      case "levantamento":
        return "text-destructive";
      default:
        return "text-foreground";
    }
  };

  if (loading) {
    return <div className="animate-pulse h-48 bg-surface-container rounded-xl" />;
  }

  if (transactions.length === 0) {
    return (
      <div className="bg-surface-container rounded-xl p-6 text-center border border-outline-variant/10">
        <p className="text-muted-foreground">Nenhuma transação ainda</p>
      </div>
    );
  }

  return (
    <div className="bg-surface-container rounded-xl border border-outline-variant/10 overflow-hidden">
      <div className="p-4 border-b border-outline-variant/10">
        <h3 className="font-bold text-foreground">Histórico</h3>
      </div>
      <div className="divide-y divide-outline-variant/10">
        {transactions.map((tx) => (
          <div key={tx.id} className="p-4 flex items-center gap-4">
            <div className="p-2 bg-surface-container-low rounded-lg">
              {getTransactionIcon(tx.tipo)}
            </div>
            <div className="flex-1">
              <p className="font-medium text-foreground capitalize">
                {tx.tipo.replace("_", " ")}
              </p>
              {tx.descricao && (
                <p className="text-xs text-muted-foreground">{tx.descricao}</p>
              )}
              <p className="text-xs text-muted-foreground/60">
                {new Date(tx.createdAt).toLocaleDateString("pt-PT")}
              </p>
            </div>
            <p className={`font-bold ${getTransactionColor(tx.tipo)}`}>
              {tx.valor >= 0 ? "+" : ""}{formatCurrency(tx.valor)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
