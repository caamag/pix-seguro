import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupCnpj } from "./services";

const json = (status: number, body?: unknown) =>
  new Response(body ? JSON.stringify(body) : null, { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("lookupCnpj", () => {
  it("cai para a Minha Receita quando a BrasilAPI responde 429, e usa cache depois", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("brasilapi") ? json(429) : json(200, { razao_social: "EMPRESA X LTDA", descricao_situacao_cadastral: "ATIVA" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const info = await lookupCnpj("03007331000141");
    expect(info).toMatchObject({ razaoSocial: "EMPRESA X LTDA", situacao: "ATIVA", source: "Minha Receita" });
    await lookupCnpj("03007331000141");
    expect(fetchMock).toHaveBeenCalledTimes(2); // 2ª chamada veio do cache
  });

  it("404 é definitivo (CNPJ inexistente)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(404)));
    expect(await lookupCnpj("11444777000161")).toBeNull();
  });

  it("todas as bases falhando → erro explicando cada uma", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(429)));
    await expect(lookupCnpj("45997418000153")).rejects.toThrow(/BrasilAPI.*429.*Minha Receita.*CNPJ\.ws/);
  });
});
