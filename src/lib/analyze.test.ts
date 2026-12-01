import { describe, expect, it } from "vitest";
import { analyze, type AnalyzeDeps } from "./analyze";
import { analyzePageText } from "./pageSignals";
import { buildPix, parsePix } from "./pix";
import { nameMatchScore } from "./text";
import type { PageInfo } from "./types";

const NOW = new Date("2026-12-01T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

const deps = (registeredDaysAgo: number, cnpjExists = true): AnalyzeDeps => ({
  now: () => NOW,
  lookupDomain: async (domain) => ({ domain, registeredAt: daysAgo(registeredDaysAgo), source: "teste" }),
  lookupCnpj: async (cnpj) =>
    cnpjExists
      ? { cnpj, razaoSocial: "TECNO MAIS COMERCIO DE ELETRONICOS LTDA", nomeFantasia: "TECNO MAIS", situacao: "ATIVA", dataInicioAtividade: "2015-03-10" }
      : null,
});

const page = (text: string, overrides: Partial<PageInfo> = {}): PageInfo => ({
  url: "https://www.tecnomais.com.br/checkout",
  hostname: "www.tecnomais.com.br",
  title: "Tecno Mais - Eletrônicos",
  headings: ["Finalizar compra"],
  text,
  ...overrides,
});

const LEGIT_TEXT =
  "iPhone 15 R$ 5.999,00 em até 10x sem juros no cartão ou Pix. Boleto bancário. Tecno Mais Comércio de Eletrônicos LTDA - CNPJ 11.222.333/0001-81";

describe("nameMatchScore", () => {
  it("casa nome truncado com o título", () => {
    expect(nameMatchScore("TECNO MAIS COMERCIO DE EL", ["Tecno Mais - Eletrônicos"])).toBeGreaterThanOrEqual(0.5);
  });
  it("casa nome com o domínio", () => {
    expect(nameMatchScore("TECNOMAIS LTDA", ["tecnomais"])).toBe(1);
  });
  it("não casa nomes sem relação", () => {
    expect(nameMatchScore("JOSE DA SILVA SANTOS", ["Tecno Mais - Eletrônicos", "tecnomais"])).toBe(0);
  });
});

describe("analyzePageText", () => {
  it("encontra desconto de/por, produto caro e urgência", () => {
    const s = analyzePageText("iPhone 15 Pro de R$ 8.999,00 por R$ 1.499,00 somente no PIX! Últimas unidades");
    expect(s.maxDiscount).toBe(83);
    expect(s.expensiveProducts).toContain("iphone");
    expect(s.urgency.length).toBeGreaterThan(0);
  });
});

describe("analyze", () => {
  it("loja legítima → seguro", async () => {
    const pix = parsePix(buildPix({ key: "11222333000181", merchantName: "TECNO MAIS COMERCIO DE EL", merchantCity: "SAO PAULO", amount: 5999 }));
    const r = await analyze(pix, page(LEGIT_TEXT), deps(3000));
    expect(r.checks.filter((c) => c.status === "danger" || c.status === "warning")).toEqual([]);
    expect(r.verdict).toBe("seguro");
  });

  it("site novo + recebedor pessoa física + desconto absurdo → perigo", async () => {
    const pix = parsePix(buildPix({ key: "52998224725", merchantName: "JOSE DA SILVA SANTOS", merchantCity: "RECIFE", amount: 1499 }));
    const r = await analyze(
      pix,
      page("iPhone 15 Pro de R$ 8.999,00 por R$ 1.499,00 pague no PIX", { title: "Tecno Mais Ofertas" }),
      deps(10),
    );
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
    expect(byId).toMatchObject({ recebedor: "warning", nome: "warning", dominio: "danger", cnpj: "warning", desconto: "danger" });
    expect(byId.pagamento).toBeUndefined();
    expect(r.verdict).toBe("perigo");
  });

  it("CNPJ do site inexistente → danger", async () => {
    const pix = parsePix(buildPix({ key: "contato@tecnomais.com.br", merchantName: "TECNO MAIS", merchantCity: "SAO PAULO" }));
    const r = await analyze(pix, page(LEGIT_TEXT), deps(3000, false));
    expect(r.checks.find((c) => c.id === "cnpj")?.status).toBe("danger");
  });

  it("código adulterado → inválido sem consultas", async () => {
    const code = buildPix({ key: "contato@x.com", merchantName: "LOJA X", merchantCity: "SP" }).replace("LOJA X", "LOJA Y");
    const r = await analyze(parsePix(code), page(LEGIT_TEXT), deps(3000));
    expect(r.verdict).toBe("invalido");
  });

  it("sem página → só checa o código", async () => {
    const pix = parsePix(buildPix({ key: "contato@x.com", merchantName: "LOJA X", merchantCity: "SP" }));
    const r = await analyze(pix, null, deps(3000));
    expect(r.checks.map((c) => c.id)).toEqual(["estrutura", "recebedor", "pagina"]);
  });
});

describe("nome loja × recebedor", () => {
  it("loja comum + recebedor sem relação → atenção", async () => {
    const r = await analyze(
      parsePix(buildPix({ key: "contato@x.com", merchantName: "JOSE DA SILVA SANTOS", merchantCity: "RECIFE" })),
      page(LEGIT_TEXT),
      deps(3000),
    );
    expect(r.checks.find((c) => c.id === "nome")?.status).toBe("warning");
    expect(r.verdict).toBe("atencao");
  });

  it("marketplace: nome diferente é só informativo", async () => {
    const r = await analyze(
      parsePix(buildPix({ key: "contato@x.com", merchantName: "LOJA DO JOAO ELETRONICOS", merchantCity: "SP" })),
      page("Vendido por Loja do João", { hostname: "produto.mercadolivre.com.br", title: "Fone Bluetooth | Mercado Livre" }),
      deps(3000),
    );
    const nome = r.checks.find((c) => c.id === "nome")!;
    expect(nome.status).toBe("info");
    expect(nome.message).toMatch(/Mercado Livre é um marketplace/);
  });

  it("plataforma de pagamento: só informativo", async () => {
    const r = await analyze(
      parsePix(buildPix({ key: "contato@x.com", merchantName: "PAGSEGURO INTERNET", merchantCity: "SP" })),
      page(LEGIT_TEXT),
      deps(3000),
    );
    expect(r.checks.find((c) => c.id === "nome")?.status).toBe("info");
  });
});
