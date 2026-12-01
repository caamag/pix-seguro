/**
 * Decodificador do BR Code (Pix "copia e cola"), baseado no padrão EMV® QRCPS-MPM
 * e no Manual de Padrões para Iniciação do Pix do Banco Central.
 */

import { isValidCnpj, isValidCpf, onlyDigits } from "./documents";

export interface TlvField {
  id: string;
  length: number;
  value: string;
}

export type PixKeyType = "cpf" | "cnpj" | "email" | "telefone" | "aleatoria" | "desconhecida";

export interface PixData {
  raw: string;
  payloadFormat: string;
  /** "11" = estático (reutilizável), "12" = dinâmico (uso único). */
  pointOfInitiation?: string;
  isDynamic: boolean;
  gui: string;
  key?: string;
  keyType?: PixKeyType;
  description?: string;
  /** URL do payload JSON (Pix dinâmico/cobrança). */
  locationUrl?: string;
  merchantCategoryCode?: string;
  currency?: string;
  amount?: number;
  countryCode?: string;
  merchantName: string;
  merchantCity: string;
  postalCode?: string;
  txid?: string;
  crc: string;
  crcComputed: string;
}

export class PixParseError extends Error {}

/** CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF) — usado no campo 63 do BR Code. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  const bytes = new TextEncoder().encode(payload);
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Lê campos TLV (ID de 2 dígitos + tamanho de 2 dígitos + valor). */
export function parseTlv(input: string): TlvField[] {
  const fields: TlvField[] = [];
  let i = 0;
  while (i < input.length) {
    const id = input.slice(i, i + 2);
    const lenStr = input.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(lenStr)) {
      throw new PixParseError(`Estrutura inválida na posição ${i}.`);
    }
    const length = Number(lenStr);
    const value = input.slice(i + 4, i + 4 + length);
    if (value.length !== length) {
      throw new PixParseError(`Campo ${id} está incompleto (esperado ${length} caracteres).`);
    }
    fields.push({ id, length, value });
    i += 4 + length;
  }
  return fields;
}

const get = (fields: TlvField[], id: string) => fields.find((f) => f.id === id)?.value;

export function detectKeyType(key: string): PixKeyType {
  const k = key.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return "aleatoria";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) return "email";
  if (/^\+55\d{10,11}$/.test(k)) return "telefone";
  const digits = onlyDigits(k);
  if (digits.length === k.replace(/[.\-/]/g, "").length) {
    if (digits.length === 14 && isValidCnpj(digits)) return "cnpj";
    if (digits.length === 11 && isValidCpf(digits)) return "cpf";
  }
  return "desconhecida";
}

/** Limpa o texto colado (quebras de linha, espaços nas pontas). */
export function normalizePixInput(input: string): string {
  return input.replace(/[\r\n\t]/g, "").trim();
}

export function parsePix(input: string): PixData {
  const raw = normalizePixInput(input);
  if (!raw) throw new PixParseError("Cole um código Pix para verificar.");
  if (!raw.startsWith("000201")) {
    throw new PixParseError(
      "Isto não parece um código Pix copia e cola (deveria começar com 000201).",
    );
  }

  const fields = parseTlv(raw);
  const last = fields[fields.length - 1];
  if (!last || last.id !== "63" || last.length !== 4) {
    throw new PixParseError("O código não termina com o campo de verificação (CRC).");
  }

  const crcComputed = crc16(raw.slice(0, raw.length - 4));
  const crc = last.value.toUpperCase();

  // Campo de conta do recebedor: IDs 26 a 51, GUI "br.gov.bcb.pix".
  let gui = "";
  let account: TlvField[] | undefined;
  for (const f of fields) {
    const n = Number(f.id);
    if (n >= 26 && n <= 51) {
      try {
        const sub = parseTlv(f.value);
        const g = get(sub, "00") ?? "";
        if (g.toLowerCase() === "br.gov.bcb.pix") {
          gui = g;
          account = sub;
          break;
        }
      } catch {
        /* ignora campos que não sejam TLV */
      }
    }
  }
  if (!account) {
    throw new PixParseError("O código não contém dados de conta Pix (br.gov.bcb.pix).");
  }

  const key = get(account, "01");
  const locationUrl = get(account, "25");
  const additional = get(fields, "62");
  let txid: string | undefined;
  if (additional) {
    try {
      txid = get(parseTlv(additional), "05");
    } catch {
      /* campo adicional malformado: ignora */
    }
  }

  const amountStr = get(fields, "54");
  const amount = amountStr !== undefined ? Number(amountStr) : undefined;
  const pointOfInitiation = get(fields, "01");

  return {
    raw,
    payloadFormat: get(fields, "00") ?? "",
    pointOfInitiation,
    isDynamic: Boolean(locationUrl) || pointOfInitiation === "12",
    gui,
    key,
    keyType: key ? detectKeyType(key) : undefined,
    description: get(account, "02"),
    locationUrl: locationUrl
      ? locationUrl.startsWith("http")
        ? locationUrl
        : `https://${locationUrl}`
      : undefined,
    merchantCategoryCode: get(fields, "52"),
    currency: get(fields, "53"),
    amount: Number.isFinite(amount) ? amount : undefined,
    countryCode: get(fields, "58"),
    merchantName: (get(fields, "59") ?? "").trim(),
    merchantCity: (get(fields, "60") ?? "").trim(),
    postalCode: get(fields, "61"),
    txid,
    crc,
    crcComputed,
  };
}

export interface PixValidationIssue {
  level: "danger" | "warning";
  message: string;
}

/** Verificações estruturais do código já decodificado. */
export function validatePixStructure(pix: PixData): PixValidationIssue[] {
  const issues: PixValidationIssue[] = [];
  if (pix.crc !== pix.crcComputed) {
    issues.push({
      level: "danger",
      message: `CRC inválido (código traz ${pix.crc}, o correto seria ${pix.crcComputed}). O código foi alterado ou está corrompido.`,
    });
  }
  if (pix.payloadFormat !== "01") {
    issues.push({ level: "danger", message: "Versão do payload diferente de 01." });
  }
  if (!pix.key && !pix.locationUrl) {
    issues.push({ level: "danger", message: "O código não possui chave Pix nem URL de cobrança." });
  }
  if (pix.key && pix.keyType === "desconhecida") {
    issues.push({ level: "warning", message: "A chave Pix não tem um formato reconhecido." });
  }
  if (pix.currency && pix.currency !== "986") {
    issues.push({ level: "danger", message: `Moeda ${pix.currency} — Pix deve ser em Real (986).` });
  }
  if (pix.countryCode && pix.countryCode !== "BR") {
    issues.push({ level: "warning", message: `País do recebedor: ${pix.countryCode}.` });
  }
  if (!pix.merchantName) {
    issues.push({ level: "danger", message: "O código não informa o nome do recebedor." });
  }
  return issues;
}

/** Monta um BR Code estático — usado nos testes e na loja de exemplo. */
export function buildPix(opts: {
  key: string;
  merchantName: string;
  merchantCity: string;
  amount?: number;
  txid?: string;
  description?: string;
}): string {
  const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;
  const account =
    tlv("00", "br.gov.bcb.pix") + tlv("01", opts.key) + (opts.description ? tlv("02", opts.description) : "");
  const payload =
    tlv("00", "01") +
    tlv("26", account) +
    tlv("52", "0000") +
    tlv("53", "986") +
    (opts.amount !== undefined ? tlv("54", opts.amount.toFixed(2)) : "") +
    tlv("58", "BR") +
    tlv("59", opts.merchantName.slice(0, 25)) +
    tlv("60", opts.merchantCity.slice(0, 15)) +
    tlv("62", tlv("05", opts.txid ?? "***")) +
    "6304";
  return payload + crc16(payload);
}

export const keyTypeLabel: Record<PixKeyType, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  aleatoria: "Chave aleatória",
  desconhecida: "Desconhecida",
};
