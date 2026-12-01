import { afterEach, describe, expect, it, vi } from "vitest";
import { CNPJ_PROVIDERS, lookupCnpj, lookupDomain, registrableDomain } from "./services";
import { jsonResponse } from "../test/chrome";

afterEach(() => vi.unstubAllGlobals());

const rdapBody = {
  events: [
    { eventAction: "registration", eventDate: "2010-05-01T00:00:00Z" },
    { eventAction: "last changed", eventDate: "2024-01-01T00:00:00Z" },
    { eventAction: "expiration", eventDate: "2027-05-01T00:00:00Z" },
  ],
  entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Registrador X"]]] }],
};

function routeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const fn = vi.fn(async (url: string) => {
    const hit = Object.keys(routes).find((k) => url.includes(k));
    if (!hit) throw new Error(`rota inesperada: ${url}`);
    return routes[hit]();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("registrableDomain", () => {
  it("extrai o domínio registrável", () => {
    expect(registrableDomain("loja.exemplo.com.br")).toBe("exemplo.com.br");
    expect(registrableDomain("localhost")).toBeNull();
  });
});

describe("lookupDomain", () => {
  it(".br consulta o Registro.br e usa cache", async () => {
    const f = routeFetch({ "rdap.registro.br": () => jsonResponse(200, rdapBody) });
    const info = await lookupDomain("teste-br-1.com.br");
    expect(info).toMatchObject({ domain: "teste-br-1.com.br", registrar: "Registrador X", source: "RDAP Registro.br" });
    expect(info?.registeredAt?.toISOString()).toBe("2010-05-01T00:00:00.000Z");
    const again = await lookupDomain("teste-br-1.com.br");
    expect(again?.expiresAt).toBeInstanceOf(Date);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it(".br inexistente → null; erro do servidor → exceção", async () => {
    routeFetch({
      "rdap.registro.br/domain/nao-existe": () => jsonResponse(404),
      "rdap.registro.br/domain/erro": () => jsonResponse(503),
    });
    expect(await lookupDomain("nao-existe.com.br")).toBeNull();
    expect(await lookupDomain("nao-existe.com.br")).toBeNull();
    await expect(lookupDomain("erro.com.br")).rejects.toThrow(/Registro.br respondeu 503/);
  });

  it("outros TLDs usam o servidor da IANA e caem para rdap.org", async () => {
    routeFetch({
      "data.iana.org": () => jsonResponse(200, { services: [[["com"], ["https://rdap.verisign.com/com/v1/"]]] }),
      "rdap.verisign.com/com/v1/domain/ok-iana.com": () => jsonResponse(200, rdapBody),
      "rdap.verisign.com/com/v1/domain/fallback.com": () => jsonResponse(500),
      "rdap.org/domain/fallback.com": () => jsonResponse(200, { events: [] }),
      "rdap.verisign.com/com/v1/domain/sumiu.com": () => jsonResponse(404),
      "rdap.verisign.com/com/v1/domain/tudo-falha.com": () => Promise.reject(new Error("rede")),
      "rdap.org/domain/tudo-falha.com": () => jsonResponse(502),
    });
    expect((await lookupDomain("ok-iana.com"))?.source).toBe("RDAP rdap.verisign.com");
    const fb = await lookupDomain("fallback.com");
    expect(fb).toMatchObject({ source: "RDAP rdap.org", registeredAt: undefined, registrar: undefined });
    expect(await lookupDomain("sumiu.com")).toBeNull();
    await expect(lookupDomain("tudo-falha.com")).rejects.toThrow(/rdap.org respondeu 502/);
  });

  it("timeout vira erro legível", async () => {
    routeFetch({
      "rdap.registro.br/domain/lento.com.br": () => Promise.reject(new DOMException("aborted", "AbortError")),
    });
    await expect(lookupDomain("lento.com.br")).rejects.toThrow("tempo esgotado");
  });
});

describe("provedores de CNPJ", () => {
  it("mapeia a resposta do CNPJ.ws", () => {
    const ws = CNPJ_PROVIDERS.find((p) => p.name === "CNPJ.ws")!;
    expect(ws.url("123")).toContain("publica.cnpj.ws/cnpj/123");
    expect(
      ws.map(
        {
          razao_social: "EMPRESA Y",
          estabelecimento: {
            nome_fantasia: "Y",
            situacao_cadastral: "Ativa",
            data_inicio_atividade: "2001-01-01",
            cidade: { nome: "Osasco" },
            estado: { sigla: "SP" },
            atividade_principal: { descricao: "Comércio" },
          },
        },
        "123",
      ),
    ).toEqual({
      cnpj: "123",
      razaoSocial: "EMPRESA Y",
      nomeFantasia: "Y",
      situacao: "ATIVA",
      dataInicioAtividade: "2001-01-01",
      municipio: "OSASCO",
      uf: "SP",
      atividade: "Comércio",
      source: "CNPJ.ws",
    });
    expect(ws.map({ razao_social: "Z" }, "1")).toMatchObject({ razaoSocial: "Z", nomeFantasia: undefined });
  });

  it("usa o CNPJ.ws quando as duas primeiras falham", async () => {
    routeFetch({
      brasilapi: () => Promise.reject(new Error("offline")),
      minhareceita: () => jsonResponse(500),
      "publica.cnpj.ws": () => jsonResponse(200, { razao_social: "VIA WS" }),
    });
    expect(await lookupCnpj("27865757000102")).toMatchObject({ razaoSocial: "VIA WS", source: "CNPJ.ws" });
  });
});
