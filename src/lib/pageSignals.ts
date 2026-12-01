import { findCnpjs } from "./documents";
import { parseBrl, stripAccents } from "./text";

export interface PageSignals {
  cnpjs: string[];
  prices: number[];
  maxPrice?: number;
  /** Maiores descontos percentuais encontrados (anunciados ou calculados "de/por"). */
  maxDiscount?: number;
  discountEvidence?: string;
  expensiveProducts: string[];
  urgency: string[];
}

const EXPENSIVE_KEYWORDS = [
  "iphone", "macbook", "ipad", "apple watch", "airpods", "playstation", "ps5", "xbox",
  "nintendo switch", "galaxy s2", "galaxy z", "notebook", "smart tv", "geladeira", "air fryer",
  "rtx", "placa de video", "drone", "gopro", "bicicleta eletrica", "celular",
];

const URGENCY_PATTERNS = [
  /ultimas? (\d+ )?unidades/,
  /so hoje/,
  /oferta (relampago|termina)/,
  /queima (total|de estoque)/,
  /promocao (exclusiva|imperdivel)/,
  /estoque limitado/,
];

export function analyzePageText(rawText: string): PageSignals {
  const text = rawText.slice(0, 200_000);
  const lower = stripAccents(text).toLowerCase();

  // Preços: "R$ 1.299,90"
  const prices: number[] = [];
  for (const m of text.matchAll(/R\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)/g)) {
    const n = parseBrl(m[1]);
    if (Number.isFinite(n) && n > 0 && n < 10_000_000) prices.push(n);
  }

  // Descontos anunciados: "70% OFF", "80% de desconto"
  let maxDiscount: number | undefined;
  let discountEvidence: string | undefined;
  for (const m of lower.matchAll(/(\d{1,2})\s?%\s?(?:off|de desconto|desconto|desc\b|mais barato)/g)) {
    const pct = Number(m[1]);
    if (pct > (maxDiscount ?? 0)) {
      maxDiscount = pct;
      discountEvidence = m[0];
    }
  }
  // "De R$ 7.999,00 por R$ 1.299,00"
  for (const m of text.matchAll(
    /de:?\s*R\$\s?([\d.,]+)\s*(?:por:?|\||->|→)\s*(?:apenas\s*)?R\$\s?([\d.,]+)/gi,
  )) {
    const from = parseBrl(m[1]);
    const to = parseBrl(m[2]);
    if (from > 0 && to > 0 && to < from) {
      const pct = Math.round((1 - to / from) * 100);
      if (pct > (maxDiscount ?? 0)) {
        maxDiscount = pct;
        discountEvidence = m[0].replace(/\s+/g, " ");
      }
    }
  }

  const expensiveProducts = EXPENSIVE_KEYWORDS.filter((k) => lower.includes(k));
  const urgency = URGENCY_PATTERNS.map((p) => lower.match(p)?.[0]).filter(Boolean) as string[];

  return {
    cnpjs: findCnpjs(text),
    prices,
    maxPrice: prices.length ? Math.max(...prices) : undefined,
    maxDiscount,
    discountEvidence,
    expensiveProducts,
    urgency,
  };
}
