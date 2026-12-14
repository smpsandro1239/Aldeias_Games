import type { Sponsor } from "@/hooks/use-sponsor";
type Props = { sponsor: Sponsor | null };
export function SponsorFooter({ sponsor }: Props) {
  if (!sponsor) return null;
  if (sponsor.posicao !== "RODAPE" && sponsor.posicao !== "ALL") return null;
  if (sponsor.estado && sponsor.estado !== "ACTIVO") return null;
  const image = <img src={sponsor.logoUrl} alt={`Logótipo do patrocinador ${sponsor.nome}`} width={60} height={30} className="h-[30px] w-[60px] object-contain opacity-70" />;
  return <div className="flex w-full justify-center py-3" data-testid="sponsor-footer">{sponsor.url ? <a href={sponsor.url} target="_blank" rel="noopener noreferrer" aria-label={`Visitar ${sponsor.nome}`}>{image}</a> : image}</div>;
}
