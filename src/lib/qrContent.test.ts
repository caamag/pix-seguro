import { describe, expect, it } from "vitest";
import { classifyQr } from "./qrContent";
import { buildPix } from "./pix";

describe("classifyQr", () => {
  it("reconhece Pix", () => {
    expect(classifyQr(buildPix({ key: "a@b.com", merchantName: "X", merchantCity: "SP" })).kind).toBe("pix");
  });
  it("link do mesmo site (ex.: verificação de identidade) → info", () => {
    const r = classifyQr("https://liveness.mercadolivre.com.br/liveness/detection/invite?token=abc", "www.mercadolivre.com.br");
    expect(r).toMatchObject({ kind: "url", sameSite: true, intent: "info", host: "liveness.mercadolivre.com.br" });
  });
  it("link para outro domínio → warning", () => {
    expect(classifyQr("https://pagamento-seguro.xyz/pix", "www.mercadolivre.com.br")).toMatchObject({ sameSite: false, intent: "warning" });
  });
  it("http → danger", () => {
    expect(classifyQr("http://exemplo.com", "exemplo.com").intent).toBe("danger");
  });
  it("texto comum", () => {
    expect(classifyQr("WIFI:S:casa;T:WPA;P:123;;").kind).toBe("text");
  });
});
