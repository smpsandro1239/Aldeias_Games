import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SponsorHeader } from "@/components/sponsors/SponsorHeader";
import { SponsorResult } from "@/components/sponsors/SponsorResult";
import { SponsorFooter } from "@/components/sponsors/SponsorFooter";
import type { Sponsor } from "@/hooks/use-sponsor";
const sponsor: Sponsor = { nome: "Associação Local", logoUrl: "https://placehold.co/120x60", url: "https://example.com", posicao: "TOPO", estado: "ACTIVO" };
describe("componentes de patrocínio F7", () => {
  it("apresenta o banner de topo, texto legal, alt e link em nova aba", () => {
    render(<SponsorHeader sponsor={sponsor} />);
    expect(screen.getByTestId("sponsor-header")).toBeTruthy();
    expect(screen.getByText("Patrocínio: Associação Local")).toBeTruthy();
    expect(screen.getByAltText("Logótipo do patrocinador Associação Local")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link").getAttribute("rel")).toContain("noopener");
  });
  it("não apresenta componentes sem patrocinador", () => {
    const { rerender } = render(<SponsorHeader sponsor={null} />);
    expect(screen.queryByTestId("sponsor-header")).toBeNull();
    rerender(<SponsorResult sponsor={null} />);
    expect(screen.queryByTestId("sponsor-result")).toBeNull();
    rerender(<SponsorFooter sponsor={null} />);
    expect(screen.queryByTestId("sponsor-footer")).toBeNull();
  });
  it("filtra posições e estados que não correspondem", () => {
    const { rerender } = render(<SponsorHeader sponsor={{ ...sponsor, posicao: "LATERAL" }} />);
    expect(screen.queryByTestId("sponsor-header")).toBeNull();
    rerender(<SponsorHeader sponsor={{ ...sponsor, estado: "SUSPENSO" }} />);
    expect(screen.queryByTestId("sponsor-header")).toBeNull();
  });
  it("apresenta resultado e rodapé nas posições correspondentes", () => {
    const { rerender } = render(<SponsorResult sponsor={{ ...sponsor, posicao: "LATERAL" }} />);
    expect(screen.getByTestId("sponsor-result")).toBeTruthy();
    rerender(<SponsorFooter sponsor={{ ...sponsor, posicao: "RODAPE" }} />);
    expect(screen.getByTestId("sponsor-footer")).toBeTruthy();
    expect(screen.getByAltText("Logótipo do patrocinador Associação Local")).toBeTruthy();
  });
  it("ALL pode ocupar cada uma das posições", () => {
    const all = { ...sponsor, posicao: "ALL" as const };
    const { rerender } = render(<SponsorHeader sponsor={all} />);
    expect(screen.getByTestId("sponsor-header")).toBeTruthy();
    rerender(<SponsorResult sponsor={all} />);
    expect(screen.getByTestId("sponsor-result")).toBeTruthy();
    rerender(<SponsorFooter sponsor={all} />);
    expect(screen.getByTestId("sponsor-footer")).toBeTruthy();
  });
});
