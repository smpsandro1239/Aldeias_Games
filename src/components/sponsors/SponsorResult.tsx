import type { Sponsor } from "@/hooks/use-sponsor";
type Props = { sponsor: Sponsor | null };
export function SponsorResult({ sponsor }: Props) {
  if (!sponsor) return null;
  if (sponsor.posicao !== "LATERAL" && sponsor.posicao !== "ALL") return null;
  if (sponsor.estado && sponsor.estado !== "ACTIVO") return null;
  const content = <div className="flex min-h-[80px] w-full items-center justify-center gap-4 rounded-xl border border-border/60 bg-muted/40 px-4 py-2" data-testid="sponsor-result"><img src={sponsor.logoUrl} alt={`Logótipo do patrocinador ${sponsor.nome}`} width={120} height={60} className="max-h-[60px] w-[120px] object-contain" /><span className="text-sm font-medium">Patrocínio: {sponsor.nome}</span></div>;
  return sponsor.url ? <a href={sponsor.url} target="_blank" rel="noopener noreferrer" aria-label={`Visitar ${sponsor.nome}`}>{content}</a> : content;
}
