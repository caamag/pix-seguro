import { describe, expect, it } from "vitest";
import { analyze, describeAge, type AnalyzeDeps } from "./analyze";
import { buildPix, parsePix, validatePixStructure, crc16 } from "./pix";
import type { CnpjInfo, PageInfo } from "./types";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const company = (over: Partial<CnpjInfo> = {}): CnpjInfo => ({
  cnpj: "11444777000161",
  razaoSocial: "TECNO MAIS LTDA",
  situacao: "ATIVA",
  dataInicioAtividade: "2010-01-01",
  municipio: "SAO PAULO",
  uf: "SP",
  source: "teste",
  ...over,
});

const page = (text: string, over: Partial<PageInfo> = {}): PageInfo => ({
  url: "https://www.tecnomais.com.br/",
  hostname: "www.tecnomais.com.br",
  title: "Tecno Mais",
  headings: [],
  text,
  ...over,
});

const deps = (over: Partial<AnalyzeDeps> = {}): AnalyzeDeps => ({
  now: () => NOW,
  lookupDomain: async (domain) => ({ domain, registeredAt: ago(4000), source: "teste", registrar: "Reg" }),
  lookupCnpj: async (cnpj) => company({ cnpj }),
  ...over,
});

const pixEmail = (name = "TECNO MAIS", amount?: number) =>
  parsePix(buildPix({ key: "contato@tecnomais.com.br", merchantName: name, merchantCity: "SP", amount }));

const statusOf = async (id: string, ...args: Parameters<typeof analyze>) =>
  (await analyze(...args)).checks.find((c) => c.id === id);

describe("idade do domínio", () => {
  it("falha de RDAP, domínio sem data e domínio inexistente", async () => {
    expect(
      (await statusOf("dominio", pixEmail(), page(""), deps({ lookupDomain: async () => Promise.reject(new Error("off")) })))?.status,
    ).toBe("error");
    expect(
      (await statusOf("dominio", pixEmail(), page(""), deps({ lookupDomain: async (d) => ({ domain: d, source: "x" }) })))?.status,
    ).toBe("warning");
    expect((await statusOf("dominio", pixEmail(), page(""), deps({ lookupDomain: async () => null })))?.status).toBe("danger");
  });

  it("domínio local é ignorado", async () => {
    expect((await statusOf("dominio", pixEmail(), page("", { hostname: "localhost" }), deps()))?.status).toBe("skipped");
  });

  it("site de 3 meses: atenção; com produto caro: risco", async () => {
    const young = deps({ lookupDomain: async (d) => ({ domain: d, registeredAt: ago(120), source: "x" }) });
    expect((await statusOf("dominio", pixEmail(), page("Fone R$ 99,00"), young))?.status).toBe("warning");
    const younger = deps({ lookupDomain: async (d) => ({ domain: d, registeredAt: ago(60), source: "x" }) });
    expect((await statusOf("dominio", pixEmail("TECNO MAIS", 5000), page("iPhone 15"), younger))?.status).toBe("danger");
  });
});

describe("CNPJ do site", () => {
  const withCnpj = page("Tecno Mais LTDA CNPJ 11.444.777/0001-61");

  it("inexistente, inativo, recente e erro de consulta", async () => {
    expect((await statusOf("cnpj", pixEmail(), withCnpj, deps({ lookupCnpj: async () => null })))?.status).toBe("danger");
    expect(
      (await statusOf("cnpj", pixEmail(), withCnpj, deps({ lookupCnpj: async () => company({ situacao: "BAIXADA" }) })))?.status,
    ).toBe("danger");
    expect(
      (await statusOf("cnpj", pixEmail(), withCnpj, deps({ lookupCnpj: async () => company({ dataInicioAtividade: "2026-10-01", nomeFantasia: "TM" }) })))
        ?.message,
    ).toMatch(/menos de 6 meses/);
    expect(
      (await statusOf("cnpj", pixEmail(), withCnpj, deps({ lookupCnpj: async () => Promise.reject(new Error("429")) })))?.status,
    ).toBe("error");
  });
});

describe("CNPJ da chave Pix", () => {
  const pixCnpj = parsePix(buildPix({ key: "11444777000161", merchantName: "TECNO MAIS", merchantCity: "SP" }));

  it("chave CNPJ ativa e igual ao site → ok", async () => {
    const r = await statusOf("chave-cnpj", pixCnpj, page("CNPJ 11.444.777/0001-61"), deps());
    expect(r?.status).toBe("ok");
  });

  it("diferente do site, inexistente, inativa e erro", async () => {
    expect((await statusOf("chave-cnpj", pixCnpj, page("CNPJ 11.222.333/0001-81"), deps()))?.status).toBe("warning");
    expect((await statusOf("chave-cnpj", pixCnpj, null, deps({ lookupCnpj: async () => null })))?.status).toBe("danger");
    expect(
      (await statusOf("chave-cnpj", pixCnpj, null, deps({ lookupCnpj: async () => company({ situacao: "INAPTA" }) })))?.status,
    ).toBe("danger");
    expect(
      (await statusOf("chave-cnpj", pixCnpj, null, deps({ lookupCnpj: async () => Promise.reject(new Error("x")) })))?.status,
    ).toBe("error");
  });
});

describe("descontos e nome parcial", () => {
  it("desconto de 50 a 69% gera atenção", async () => {
    expect((await statusOf("desconto", pixEmail(), page("Oferta 60% OFF"), deps()))?.status).toBe("warning");
    expect((await statusOf("desconto", pixEmail(), page("Oferta 10% OFF"), deps()))?.message).toMatch(/10%/);
  });

  it("nome que bate em parte é informativo", async () => {
    const pix = parsePix(buildPix({ key: "a@b.com", merchantName: "TECNO SOLUCOES GERAIS", merchantCity: "SP" }));
    expect((await statusOf("nome", pix, page(""), deps()))?.status).toBe("info");
  });
});

describe("describeAge", () => {
  it("formata idades", () => {
    expect(describeAge(0)).toBe("hoje");
    expect(describeAge(1)).toBe("1 dia");
    expect(describeAge(10)).toBe("10 dias");
    expect(describeAge(120)).toBe("4 meses");
    expect(describeAge(1000)).toBe("2 anos");
  });
});

describe("validação estrutural do Pix", () => {
  const rebuild = (body: string) => body + crc16(body);

  it("aponta moeda, país, chave e nome inválidos", () => {
    const body =
      "000201" +
      "2622" + "0014br.gov.bcb.pix" + "0100" +
      "52040000" + "5303840" + "5802US" + "5900" + "6002SP" + "6304";
    const issues = validatePixStructure(parsePix(rebuild(body)));
    const text = issues.map((i) => i.message).join(" | ");
    expect(text).toMatch(/chave Pix nem URL/);
    expect(text).toMatch(/Moeda 840/);
    expect(text).toMatch(/País/);
    expect(text).toMatch(/nome do recebedor/);
  });

  it("chave em formato desconhecido gera atenção", () => {
    const pix = parsePix(buildPix({ key: "chave-estranha", merchantName: "X", merchantCity: "SP" }));
    expect(validatePixStructure(pix)).toEqual([{ level: "warning", message: expect.stringMatching(/formato/) }]);
  });

  it("erros de estrutura", () => {
    expect(() => parsePix("")).toThrow(/Cole um código/);
    expect(() => parsePix("000201XX")).toThrow(/Estrutura inválida/);
    expect(() => parsePix("0002010199")).toThrow(/incompleto/);
    expect(() => parsePix("000201" + "5802BR")).toThrow(/CRC/);
    expect(() => parsePix(rebuild("000201" + "5802BR" + "6304"))).toThrow(/br.gov.bcb.pix/);
  });

  it("aceita URL de cobrança sem protocolo e campo adicional malformado", () => {
    const account = "0014br.gov.bcb.pix" + "2513pix.banco.com";
    const body = "000201" + `26${account.length}${account}` + "5802BR" + "5904LOJA" + "6002SP" + "6204XXXX" + "6304";
    const pix = parsePix(rebuild(body));
    expect(pix.locationUrl).toBe("https://pix.banco.com");
    expect(pix.txid).toBeUndefined();
    expect(pix.isDynamic).toBe(true);
  });
});
