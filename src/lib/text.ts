/** Utilitários de normalização e comparação de nomes. */

const STOPWORDS = new Set([
  "LTDA", "ME", "EPP", "EIRELI", "SA", "S", "A", "MEI", "SLU", "CIA", "COMERCIO", "COMERCIAL",
  "SERVICOS", "INDUSTRIA", "DE", "DA", "DO", "DAS", "DOS", "E", "EM", "LOJA", "LOJAS", "STORE",
  "SHOP", "OFICIAL", "ONLINE", "COM", "BR", "WWW", "THE", "INC", "LTD", "DIGITAL", "VAREJO",
  "IMPORTACAO", "EXPORTACAO", "ELETRONICOS", "PRODUTOS",
]);

export const stripAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export const normalizeName = (s: string) =>
  stripAccents(s).toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export const significantTokens = (s: string) =>
  normalizeName(s)
    .split(" ")
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

export const compact = (s: string) => normalizeName(s).replace(/ /g, "");

/**
 * Mede o quanto o nome do recebedor (limitado a 25 caracteres no Pix, então
 * pode vir cortado) aparece nas referências da loja (título, domínio, razão social…).
 * Retorna 0 a 1.
 */
export function nameMatchScore(merchantName: string, references: string[]): number {
  const tokens = significantTokens(merchantName);
  if (!tokens.length) return 0;
  const refsCompact = references.map(compact).filter(Boolean);
  const refTokens = references.flatMap(significantTokens);
  if (!refsCompact.length) return 0;

  const merchantCompact = tokens.join("");
  if (merchantCompact.length >= 4 && refsCompact.some((r) => r.includes(merchantCompact) || (r.length >= 4 && merchantCompact.includes(r)))) {
    return 1;
  }

  let matched = 0;
  tokens.forEach((t, i) => {
    const isLast = i === tokens.length - 1;
    const hit =
      refTokens.includes(t) ||
      (t.length >= 4 && refsCompact.some((r) => r.includes(t))) ||
      // último token pode ter sido truncado pelo limite de 25 caracteres
      (isLast && t.length >= 3 && refTokens.some((r) => r.startsWith(t)));
    if (hit) matched++;
  });
  return matched / tokens.length;
}

/** Intermediadores de pagamento comuns que aparecem como recebedor do Pix. */
const GATEWAYS = [
  "MERCADO PAGO", "MERCADOPAGO", "PAGSEGURO", "PAGBANK", "PAGAR ME", "PAGARME", "EBANX", "ASAAS",
  "IUGU", "STONE", "CIELO", "GETNET", "ADYEN", "STRIPE", "PICPAY", "VINDI", "APPMAX", "YAPAY",
  "VINDI", "SHOPEE", "AMAZON", "MAGALU", "NUVEMSHOP", "PAYPAL", "SAFE2PAY", "JUNO", "GERENCIANET",
  "EFI", "PAGALEVE", "OPENPIX", "WOOVI", "CELCOIN", "ZOOP", "PAGHIPER", "PAYMEE", "HOTMART", "KIWIFY",
];

export function detectGateway(merchantName: string): string | undefined {
  const n = normalizeName(merchantName);
  return GATEWAYS.find((g) => n.includes(g) || compact(n).includes(g.replace(/ /g, "")));
}

/** Marketplaces: o site intermedia vendas de vários lojistas. Nome → domínios do grupo. */
const MARKETPLACES: { name: string; domains: string[] }[] = [
  { name: "Mercado Livre", domains: ["mercadolivre.com.br", "mercadolivre.com", "mercadolibre.com", "mercadopago.com.br", "mercadopago.com"] },
  { name: "Shopee", domains: ["shopee.com.br", "shopee.com"] },
  { name: "Amazon", domains: ["amazon.com.br", "amazon.com"] },
  { name: "Magalu", domains: ["magazineluiza.com.br", "magalu.com", "magalu.com.br"] },
  { name: "Americanas", domains: ["americanas.com.br", "submarino.com.br", "shoptime.com.br", "americanas.io"] },
  { name: "Casas Bahia", domains: ["casasbahia.com.br", "pontofrio.com.br", "extra.com.br", "grupocasasbahia.com.br"] },
  { name: "Carrefour", domains: ["carrefour.com.br"] },
  { name: "AliExpress", domains: ["aliexpress.com", "alibaba.com"] },
  { name: "Shein", domains: ["shein.com", "shein.com.br"] },
  { name: "Temu", domains: ["temu.com"] },
  { name: "OLX", domains: ["olx.com.br"] },
  { name: "Enjoei", domains: ["enjoei.com.br"] },
  { name: "Netshoes", domains: ["netshoes.com.br"] },
  { name: "KaBuM!", domains: ["kabum.com.br"] },
  { name: "Elo7", domains: ["elo7.com.br"] },
  { name: "MadeiraMadeira", domains: ["madeiramadeira.com.br"] },
  { name: "Hotmart", domains: ["hotmart.com"] },
  { name: "Kiwify", domains: ["kiwify.com.br", "kiwify.com"] },
];

const matchesDomain = (host: string, d: string) => host === d || host.endsWith(`.${d}`);

function marketplaceOf(hostname: string) {
  const host = hostname.toLowerCase();
  return MARKETPLACES.find((m) => m.domains.some((d) => matchesDomain(host, d)));
}

export function detectMarketplace(hostname: string): string | undefined {
  return marketplaceOf(hostname)?.name;
}

/** Os dois hosts são do mesmo site ou do mesmo grupo de marketplace? (ex.: mercadolibre.com × mercadolivre.com.br) */
export function sameSiteGroup(hostA: string, hostB: string, registrable: (h: string) => string | null): boolean {
  const a = registrable(hostA.toLowerCase());
  const b = registrable(hostB.toLowerCase());
  if (a && b && a === b) return true;
  const ma = marketplaceOf(hostA);
  return !!ma && ma === marketplaceOf(hostB);
}

/** Converte "1.299,90" / "1299.90" em número. */
export function parseBrl(value: string): number {
  const v = value.trim();
  if (/,\d{1,2}$/.test(v)) return Number(v.replace(/\./g, "").replace(",", "."));
  return Number(v.replace(/,/g, ""));
}

export const formatBrl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
