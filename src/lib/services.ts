import { getDomain, getPublicSuffix } from "tldts";
import { cacheGet, cacheSet, DAY_MS, HOUR } from "./cache";
import type { CnpjInfo } from "./types";

const TIMEOUT_MS = 10_000;

export class HttpError extends Error {
  constructor(
    public status: number,
    public source: string,
  ) {
    super(status === 429 ? `${source}: limite de consultas atingido (429)` : `${source} respondeu ${status}`);
  }
}

async function fetchJson<T>(url: string): Promise<{ status: number; data?: T }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/rdap+json, application/json" },
    });
    if (!res.ok) return { status: res.status };
    return { status: res.status, data: (await res.json()) as T };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new Error("tempo esgotado");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ----------------------------- RDAP / WHOIS ----------------------------- */

export interface DomainInfo {
  domain: string;
  registeredAt?: Date;
  updatedAt?: Date;
  expiresAt?: Date;
  registrar?: string;
  source: string;
}

interface RdapResponse {
  events?: { eventAction: string; eventDate: string }[];
  entities?: { roles?: string[]; vcardArray?: [string, [string, object, string, string][]] }[];
}

/** Domínio registrável (ex.: loja.exemplo.com.br → exemplo.com.br). */
export function registrableDomain(hostname: string): string | null {
  return getDomain(hostname, { allowPrivateDomains: false }) ?? null;
}

let bootstrapCache: [string[], string[]][] | null = null;

async function rdapServerFor(domain: string): Promise<string | null> {
  const tld = getPublicSuffix(domain)?.split(".").pop();
  if (!tld) return null;
  if (!bootstrapCache) {
    const { data } = await fetchJson<{ services: [string[], string[]][] }>(
      "https://data.iana.org/rdap/dns.json",
    );
    bootstrapCache = data?.services ?? [];
  }
  const svc = bootstrapCache.find(([tlds]) => tlds.includes(tld));
  return svc?.[1]?.[0] ?? null;
}

function parseRdap(data: RdapResponse, domain: string, source: string): DomainInfo {
  const ev = (action: string) => {
    const e = data.events?.find((x) => x.eventAction === action);
    return e ? new Date(e.eventDate) : undefined;
  };
  const registrarEntity = data.entities?.find((e) => e.roles?.includes("registrar"));
  const fn = registrarEntity?.vcardArray?.[1]?.find((v) => v[0] === "fn")?.[3];
  return {
    domain,
    registeredAt: ev("registration"),
    updatedAt: ev("last changed"),
    expiresAt: ev("expiration"),
    registrar: typeof fn === "string" ? fn : undefined,
    source,
  };
}

async function fetchDomain(domain: string): Promise<DomainInfo | null> {
  if (domain.endsWith(".br")) {
    const { status, data } = await fetchJson<RdapResponse>(
      `https://rdap.registro.br/domain/${encodeURIComponent(domain)}`,
    );
    if (status === 404) return null;
    if (!data) throw new HttpError(status, "Registro.br");
    return parseRdap(data, domain, "RDAP Registro.br");
  }

  const server = await rdapServerFor(domain).catch(() => null);
  const candidates = [
    server ? `${server.replace(/\/?$/, "/")}domain/${encodeURIComponent(domain)}` : null,
    `https://rdap.org/domain/${encodeURIComponent(domain)}`,
  ].filter(Boolean) as string[];

  let lastError: unknown;
  for (const url of candidates) {
    try {
      const { status, data } = await fetchJson<RdapResponse>(url);
      if (status === 404) return null;
      if (data) return parseRdap(data, domain, `RDAP ${new URL(url).hostname}`);
      lastError = new HttpError(status, new URL(url).hostname);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("RDAP indisponível");
}

type CachedDomain = Omit<DomainInfo, "registeredAt" | "updatedAt" | "expiresAt"> & {
  registeredAt?: string;
  updatedAt?: string;
  expiresAt?: string;
};

/**
 * Consulta a data de registro do domínio via RDAP (com cache de 24h).
 * .br → Registro.br; demais TLDs → servidor indicado pela IANA, com rdap.org como reserva.
 */
export async function lookupDomain(domain: string): Promise<DomainInfo | null> {
  const key = `rdap:${domain}`;
  const cached = await cacheGet<CachedDomain | null>(key);
  const revive = (c: CachedDomain): DomainInfo => ({
    ...c,
    registeredAt: c.registeredAt ? new Date(c.registeredAt) : undefined,
    updatedAt: c.updatedAt ? new Date(c.updatedAt) : undefined,
    expiresAt: c.expiresAt ? new Date(c.expiresAt) : undefined,
  });
  if (cached !== undefined) return cached ? revive(cached) : null;

  const info = await fetchDomain(domain);
  const toStore: CachedDomain | null = info
    ? {
        ...info,
        registeredAt: info.registeredAt?.toISOString(),
        updatedAt: info.updatedAt?.toISOString(),
        expiresAt: info.expiresAt?.toISOString(),
      }
    : null;
  await cacheSet(key, toStore, info ? DAY_MS : 6 * HOUR);
  return info;
}

/* --------------------------------- CNPJ --------------------------------- */

/** Formato usado pela BrasilAPI e pela Minha Receita (mesmo esquema). */
interface MinhaReceitaCnpj {
  razao_social: string;
  nome_fantasia?: string;
  descricao_situacao_cadastral?: string;
  data_inicio_atividade?: string;
  municipio?: string;
  uf?: string;
  cnae_fiscal_descricao?: string;
}

interface CnpjWs {
  razao_social: string;
  estabelecimento?: {
    nome_fantasia?: string;
    situacao_cadastral?: string;
    data_inicio_atividade?: string;
    cidade?: { nome?: string };
    estado?: { sigla?: string };
    atividade_principal?: { descricao?: string };
  };
}

interface CnpjProvider {
  name: string;
  url: (cnpj: string) => string;
  map: (data: unknown, cnpj: string) => CnpjInfo;
}

const fromMinhaReceita = (source: string) => (raw: unknown, cnpj: string): CnpjInfo => {
  const d = raw as MinhaReceitaCnpj;
  return {
    cnpj,
    razaoSocial: d.razao_social,
    nomeFantasia: d.nome_fantasia || undefined,
    situacao: d.descricao_situacao_cadastral,
    dataInicioAtividade: d.data_inicio_atividade,
    municipio: d.municipio,
    uf: d.uf,
    atividade: d.cnae_fiscal_descricao,
    source,
  };
};

/** Ordem de consulta: se uma falhar (limite 429, fora do ar), tenta a próxima. */
export const CNPJ_PROVIDERS: CnpjProvider[] = [
  { name: "BrasilAPI", url: (c) => `https://brasilapi.com.br/api/cnpj/v1/${c}`, map: fromMinhaReceita("BrasilAPI") },
  { name: "Minha Receita", url: (c) => `https://minhareceita.org/${c}`, map: fromMinhaReceita("Minha Receita") },
  {
    name: "CNPJ.ws",
    url: (c) => `https://publica.cnpj.ws/cnpj/${c}`,
    map: (raw, cnpj) => {
      const d = raw as CnpjWs;
      const e = d.estabelecimento ?? {};
      return {
        cnpj,
        razaoSocial: d.razao_social,
        nomeFantasia: e.nome_fantasia || undefined,
        situacao: e.situacao_cadastral?.toUpperCase(),
        dataInicioAtividade: e.data_inicio_atividade,
        municipio: e.cidade?.nome?.toUpperCase(),
        uf: e.estado?.sigla,
        atividade: e.atividade_principal?.descricao,
        source: "CNPJ.ws",
      };
    },
  },
];

const inFlight = new Map<string, Promise<CnpjInfo | null>>();

async function fetchCnpj(cnpj: string): Promise<CnpjInfo | null> {
  const errors: string[] = [];
  for (const p of CNPJ_PROVIDERS) {
    try {
      const { status, data } = await fetchJson<unknown>(p.url(cnpj));
      // 404/400 é resposta definitiva: o CNPJ não existe na base da Receita.
      if (status === 404 || status === 400) return null;
      if (data) return p.map(data, cnpj);
      errors.push(new HttpError(status, p.name).message);
    } catch (e) {
      errors.push(`${p.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  throw new Error(errors.join(" · "));
}

/**
 * Retorna os dados do CNPJ ou `null` se não existir.
 * Usa cache persistente (7 dias) e deduplica consultas simultâneas.
 * Lança erro só se todos os provedores falharem.
 */
export async function lookupCnpj(cnpj: string): Promise<CnpjInfo | null> {
  const key = `cnpj:${cnpj}`;
  const cached = await cacheGet<CnpjInfo | null>(key);
  if (cached !== undefined) return cached;

  let job = inFlight.get(cnpj);
  if (!job) {
    job = fetchCnpj(cnpj).then(async (info) => {
      await cacheSet(key, info, info ? 7 * DAY_MS : DAY_MS);
      return info;
    });
    inFlight.set(cnpj, job);
    job.finally(() => inFlight.delete(cnpj)).catch(() => undefined);
  }
  return job;
}
