import { describe, expect, it } from "vitest";
import { analyze, type AnalyzeDeps } from "./analyze";
import { parsePix, validatePixStructure } from "./pix";

// Códigos reais de checkout (sem dados pessoais do comprador).
const ML =
  "00020126540014br.gov.bcb.pix0132pix_marketplace@mercadolibre.com5204000053039865406159.005802BR5910TGCLOJATGC6008So Paulo62250521mpqrinter1916423804116304F268";
const SHOPEE =
  "00020101021226850014br.gov.bcb.pix2563pix.santander.com.br/qr/v2/9d5b7b61-c9b4-4b4a-b4e7-c7f9dbbd7a9352040000530398654071221.125802BR5906SHOPEE6009SAO PAULO62070503***63044003";

const deps: AnalyzeDeps = {
  now: () => new Date("2026-12-01"),
  lookupDomain: async (domain) => ({ domain, registeredAt: new Date("1999-01-01"), source: "teste" }),
  lookupCnpj: async () => null,
};

describe("códigos reais", () => {
  it("Mercado Livre", async () => {
    const pix = parsePix(ML);
    expect(validatePixStructure(pix)).toEqual([]);
    const r = await analyze(pix, {
      url: "https://www.mercadolivre.com.br/checkout",
      hostname: "www.mercadolivre.com.br",
      title: "Mercado Livre",
      headings: [],
      text: "Pague com Pix. Vendido por TGC LOJA",
    }, deps);
    const nome = r.checks.find((c) => c.id === "nome")!;
    expect(nome.status).toBe("ok");
    expect(nome.message).toMatch(/e-mail do próprio Mercado Livre/);
  });

  it("Shopee", async () => {
    const pix = parsePix(SHOPEE);
    expect(validatePixStructure(pix)).toEqual([]);
    const r = await analyze(pix, {
      url: "https://shopee.com.br/checkout",
      hostname: "shopee.com.br",
      title: "Shopee Brasil",
      headings: [],
      text: "Pagamento via Pix",
    }, deps);
    expect(pix.isDynamic).toBe(true);
    expect(r.checks.find((c) => c.id === "nome")?.status).toBe("ok");
  });
});
