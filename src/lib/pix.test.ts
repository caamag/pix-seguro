import { describe, expect, it } from "vitest";
import { buildPix, crc16, detectKeyType, parsePix, PixParseError, validatePixStructure } from "./pix";

// Exemplo oficial do Manual de Padrões para Iniciação do Pix (BCB).
const BCB_EXAMPLE =
  "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";

describe("crc16", () => {
  it("bate com o exemplo do Banco Central", () => {
    expect(crc16(BCB_EXAMPLE.slice(0, -4))).toBe("1D3D");
  });
});

describe("parsePix", () => {
  it("decodifica o exemplo oficial", () => {
    const pix = parsePix(BCB_EXAMPLE);
    expect(pix.merchantName).toBe("Fulano de Tal");
    expect(pix.merchantCity).toBe("BRASILIA");
    expect(pix.key).toBe("123e4567-e12b-12d1-a456-426655440000");
    expect(pix.keyType).toBe("aleatoria");
    expect(pix.txid).toBe("***");
    expect(validatePixStructure(pix)).toEqual([]);
  });

  it("aceita quebras de linha e espaços nas pontas", () => {
    expect(parsePix(`  ${BCB_EXAMPLE.slice(0, 50)}\n${BCB_EXAMPLE.slice(50)}  `).merchantName).toBe("Fulano de Tal");
  });

  it("detecta CRC adulterado (ex.: nome trocado)", () => {
    const tampered = BCB_EXAMPLE.replace("Fulano de Tal", "Golpista XYZ!");
    const issues = validatePixStructure(parsePix(tampered));
    expect(issues[0].level).toBe("danger");
    expect(issues[0].message).toMatch(/CRC/);
  });

  it("rejeita texto que não é Pix", () => {
    expect(() => parsePix("https://exemplo.com")).toThrow(PixParseError);
    expect(() => parsePix("000201010212")).toThrow(PixParseError);
  });

  it("round-trip com buildPix, valor e acentos", () => {
    const code = buildPix({ key: "11222333000181", merchantName: "Loja Ação", merchantCity: "São Paulo", amount: 1299.9, txid: "PED123" });
    const pix = parsePix(code);
    expect(pix.amount).toBe(1299.9);
    expect(pix.keyType).toBe("cnpj");
    expect(pix.merchantName).toBe("Loja Ação");
    expect(pix.txid).toBe("PED123");
    expect(pix.crc).toBe(pix.crcComputed);
  });
});

describe("detectKeyType", () => {
  it.each([
    ["52998224725", "cpf"],
    ["11222333000181", "cnpj"],
    ["11.222.333/0001-81", "cnpj"],
    ["contato@loja.com.br", "email"],
    ["+5511987654321", "telefone"],
    ["12345678900", "desconhecida"],
  ])("%s → %s", (key, type) => expect(detectKeyType(key)).toBe(type));
});
