import { formatCnpj, formatCpfMasked } from "./documents";
import { analyzePageText, type PageSignals } from "./pageSignals";
import { keyTypeLabel, validatePixStructure, type PixData } from "./pix";
import { lookupCnpj, lookupDomain, registrableDomain, type DomainInfo } from "./services";
import { detectGateway, detectMarketplace, formatBrl, nameMatchScore, sameSiteGroup } from "./text";
import type { AnalysisReport, CheckResult, CnpjInfo, PageInfo, Verdict } from "./types";

export interface AnalyzeDeps {
  lookupDomain: (domain: string) => Promise<DomainInfo | null>;
  lookupCnpj: (cnpj: string) => Promise<CnpjInfo | null>;
  now: () => Date;
}

const defaultDeps: AnalyzeDeps = { lookupDomain, lookupCnpj, now: () => new Date() };

const DAY = 86_400_000;
const EXPENSIVE_THRESHOLD = 1500;

const fmtDate = (d: Date) => d.toLocaleDateString("pt-BR");
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Settled<T> = { ok: true; value: T } | { ok: false; error: string };
const settle = async <T,>(p: Promise<T>): Promise<Settled<T>> => {
  try {
    return { ok: true, value: await p };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
};

export function describeAge(days: number): string {
  if (days < 1) return "hoje";
  if (days < 60) return `${days} dia${days === 1 ? "" : "s"}`;
  if (days < 730) return `${Math.floor(days / 30)} meses`;
  return `${Math.floor(days / 365)} anos`;
}

/* ------------------------------ checks ------------------------------ */

function checkPixStructure(pix: PixData): CheckResult {
  const issues = validatePixStructure(pix);
  const danger = issues.filter((i) => i.level === "danger");
  return {
    id: "estrutura",
    title: "Código Pix",
    status: danger.length ? "danger" : issues.length ? "warning" : "ok",
    message: issues.length
      ? issues.map((i) => i.message).join(" ")
      : `Código válido (${pix.isDynamic ? "Pix dinâmico/cobrança" : "Pix estático"}), CRC conferido.`,
  };
}

function checkReceiver(pix: PixData): CheckResult {
  const details = [
    { label: "Recebedor", value: pix.merchantName || "—" },
    { label: "Cidade", value: pix.merchantCity || "—" },
  ];
  if (pix.key && pix.keyType) {
    const shown =
      pix.keyType === "cpf" ? formatCpfMasked(pix.key) : pix.keyType === "cnpj" ? formatCnpj(pix.key) : pix.key;
    details.push({ label: `Chave (${keyTypeLabel[pix.keyType]})`, value: shown });
  }
  if (pix.locationUrl) details.push({ label: "Cobrança hospedada em", value: new URL(pix.locationUrl).hostname });
  if (pix.amount !== undefined) details.push({ label: "Valor", value: formatBrl(pix.amount) });
  if (pix.description) details.push({ label: "Descrição", value: pix.description });
  if (pix.txid && pix.txid !== "***") details.push({ label: "Identificador", value: pix.txid });

  const gateway = detectGateway(pix.merchantName);
  if (pix.keyType === "cpf") {
    return {
      id: "recebedor",
      title: "Quem recebe",
      status: "warning",
      message:
        "O dinheiro vai para uma pessoa física (chave CPF). Lojas de verdade normalmente recebem em conta de empresa (CNPJ).",
      details,
    };
  }
  return {
    id: "recebedor",
    title: "Quem recebe",
    status: "info",
    message: gateway
      ? `Pagamento processado pela plataforma ${gateway}.`
      : `O Pix será pago para "${pix.merchantName}".`,
    details,
  };
}

export const NAME_CHECK_ID = "nome";
const NAME_TITLE = "Nome da loja × recebedor";

/**
 * Compara o recebedor do Pix com a loja aberta. Marketplaces e plataformas de
 * pagamento recebem por terceiros, então nesses casos o resultado é só informativo.
 */
export function checkNameMatch(pix: PixData, page: PageInfo, companies: CnpjInfo[]): CheckResult {
  const domain = registrableDomain(page.hostname) ?? page.hostname;
  const domainLabel = domain.split(".")[0];
  const references = [
    page.siteName,
    page.title,
    domainLabel,
    page.headings[0],
    ...companies.flatMap((c) => [c.razaoSocial, c.nomeFantasia]),
  ].filter(Boolean) as string[];

  const score = nameMatchScore(pix.merchantName, references);
  const marketplace = detectMarketplace(page.hostname);
  const gateway = detectGateway(pix.merchantName);
  const details = [
    { label: "Nome no Pix", value: pix.merchantName },
    { label: "Site", value: page.siteName || page.title || page.hostname },
  ];
  if (companies[0]) details.push({ label: "Empresa do site", value: companies[0].razaoSocial });
  if (marketplace) details.push({ label: "Marketplace", value: marketplace });
  if (gateway) details.push({ label: "Intermediador", value: gateway });

  if (score >= 0.5) {
    return { id: NAME_CHECK_ID, title: NAME_TITLE, status: "ok", message: "O nome do recebedor do Pix corresponde à loja aberta.", details };
  }

  // Chave de e-mail no domínio do próprio site (ou do grupo do marketplace) é evidência forte.
  const emailDomain = pix.keyType === "email" ? pix.key?.split("@")[1] : undefined;
  if (emailDomain && sameSiteGroup(emailDomain, page.hostname, registrableDomain)) {
    return {
      id: NAME_CHECK_ID,
      title: NAME_TITLE,
      status: "ok",
      message: `A chave Pix (${pix.key}) é um e-mail do próprio ${marketplace ?? domain}${
        marketplace ? `; "${pix.merchantName}" deve ser o vendedor dentro do marketplace` : ""
      }.`,
      details,
    };
  }

  if (marketplace) {
    return {
      id: NAME_CHECK_ID,
      title: NAME_TITLE,
      status: "info",
      message: `${marketplace} é um marketplace: o Pix pode ir para o próprio marketplace, um intermediador ou o vendedor anunciado. Confira se "${pix.merchantName}" é o vendedor do produto.`,
      details,
    };
  }
  if (gateway) {
    return {
      id: NAME_CHECK_ID,
      title: NAME_TITLE,
      status: "info",
      message: `O Pix vai para a plataforma de pagamento ${gateway}, o que é comum em lojas online.`,
      details,
    };
  }
  if (score > 0) {
    return {
      id: NAME_CHECK_ID,
      title: NAME_TITLE,
      status: "info",
      message: `O nome do recebedor "${pix.merchantName}" só bate em parte com o da loja. Confira se é a mesma empresa.`,
      details,
    };
  }
  return {
    id: NAME_CHECK_ID,
    title: NAME_TITLE,
    status: "warning",
    message: `O recebedor "${pix.merchantName}" não tem relação aparente com ${page.hostname}. Pergunte à loja por que o pagamento vai para outro nome antes de pagar.`,
    details,
  };
}

function checkDomain(
  page: PageInfo,
  result: Settled<DomainInfo | null> | null,
  signals: PageSignals,
  pix: PixData,
  now: Date,
): CheckResult {
  const title = "Idade do site";
  if (!result) {
    return { id: "dominio", title, status: "skipped", message: `"${page.hostname}" é um endereço local ou sem domínio público.` };
  }
  if (!result.ok) {
    return { id: "dominio", title, status: "error", message: `Não foi possível consultar o RDAP: ${result.error}` };
  }
  const info = result.value;
  if (!info || !info.registeredAt) {
    return {
      id: "dominio",
      title,
      status: info ? "warning" : "danger",
      message: info
        ? "O registro do domínio não informa a data de criação."
        : "O domínio não foi encontrado no RDAP (pode estar expirado ou não existir).",
    };
  }

  const days = Math.floor((now.getTime() - info.registeredAt.getTime()) / DAY);
  const expensive =
    signals.expensiveProducts.length > 0 ||
    (signals.maxPrice ?? 0) >= EXPENSIVE_THRESHOLD ||
    (pix.amount ?? 0) >= EXPENSIVE_THRESHOLD;
  const details = [
    { label: "Domínio", value: info.domain },
    { label: "Registrado em", value: `${fmtDate(info.registeredAt)} (há ${describeAge(days)})` },
    { label: "Fonte", value: info.source },
  ];
  if (info.registrar) details.push({ label: "Registrador", value: info.registrar });
  if (signals.expensiveProducts.length)
    details.push({ label: "Produtos de alto valor", value: signals.expensiveProducts.slice(0, 4).join(", ") });

  const product = expensive ? " vendendo produtos de alto valor" : "";
  if (days < 30) {
    return {
      id: "dominio",
      title,
      status: "danger",
      message: `Site criado há apenas ${describeAge(days)}${product}. Lojas falsas costumam ter domínios recém-registrados.`,
      details,
    };
  }
  if (days < 180) {
    return {
      id: "dominio",
      title,
      status: expensive && days < 90 ? "danger" : "warning",
      message: `Site relativamente novo: registrado há ${describeAge(days)}${product}. Pesquise a reputação da loja antes de pagar.`,
      details,
    };
  }
  return { id: "dominio", title, status: "ok", message: `Domínio registrado há ${describeAge(days)}.`, details };
}

function checkSiteCnpj(
  signals: PageSignals,
  lookups: Map<string, Settled<CnpjInfo | null>>,
  now: Date,
): CheckResult {
  const title = "CNPJ da loja";
  if (!signals.cnpjs.length) {
    return {
      id: "cnpj",
      title,
      status: "warning",
      message: "Nenhum CNPJ válido foi encontrado na página. Lojas legítimas costumam exibi-lo no rodapé.",
    };
  }

  const details: { label: string; value: string }[] = [];
  const problems: string[] = [];
  let anyActive = false;
  let errors = 0;
  let recent = false;

  for (const cnpj of signals.cnpjs.slice(0, 3)) {
    const r = lookups.get(cnpj);
    if (!r || !r.ok) {
      errors++;
      details.push({ label: formatCnpj(cnpj), value: `erro na consulta${r && !r.ok ? `: ${r.error}` : ""}` });
      continue;
    }
    if (!r.value) {
      problems.push(`O CNPJ ${formatCnpj(cnpj)} não existe na Receita Federal.`);
      details.push({ label: formatCnpj(cnpj), value: "não encontrado" });
      continue;
    }
    const c = r.value;
    details.push({ label: formatCnpj(cnpj), value: `${c.razaoSocial} — ${c.situacao ?? "?"}` });
    if (c.nomeFantasia) details.push({ label: "Nome fantasia", value: c.nomeFantasia });
    if (c.municipio) details.push({ label: "Local", value: `${c.municipio}/${c.uf}` });
    if (c.source) details.push({ label: "Fonte", value: c.source });
    if (c.dataInicioAtividade) {
      const opened = new Date(c.dataInicioAtividade);
      details.push({ label: "Abertura", value: fmtDate(opened) });
      if (now.getTime() - opened.getTime() < 180 * DAY) recent = true;
    }
    if (c.situacao && c.situacao.toUpperCase() !== "ATIVA") {
      problems.push(`O CNPJ ${formatCnpj(cnpj)} está com situação "${c.situacao}".`);
    } else {
      anyActive = true;
    }
  }

  if (problems.length && !anyActive) {
    return { id: "cnpj", title, status: "danger", message: problems.join(" "), details };
  }
  if (errors && !anyActive && !problems.length) {
    return {
      id: "cnpj",
      title,
      status: "error",
      message: "As bases de CNPJ (BrasilAPI, Minha Receita e CNPJ.ws) não responderam agora. Tente novamente em 1 minuto.",
      details,
    };
  }
  if (problems.length || recent) {
    return {
      id: "cnpj",
      title,
      status: "warning",
      message: [...problems, recent ? "A empresa foi aberta há menos de 6 meses." : ""].join(" ").trim(),
      details,
    };
  }
  return { id: "cnpj", title, status: "ok", message: "CNPJ encontrado no site e ativo na Receita Federal.", details };
}

function checkKeyCnpj(
  pix: PixData,
  keyLookup: Settled<CnpjInfo | null>,
  siteCnpjs: string[],
  page: PageInfo | null,
): CheckResult {
  const title = "CNPJ da chave Pix";
  const key = pix.key!.replace(/\D/g, "");
  if (!keyLookup.ok) return { id: "chave-cnpj", title, status: "error", message: `Erro ao consultar: ${keyLookup.error}` };
  if (!keyLookup.value) {
    return { id: "chave-cnpj", title, status: "danger", message: `A chave Pix é o CNPJ ${formatCnpj(key)}, que não existe na Receita Federal.` };
  }
  const c = keyLookup.value;
  const details = [
    { label: "CNPJ", value: formatCnpj(key) },
    { label: "Razão social", value: c.razaoSocial },
    { label: "Situação", value: c.situacao ?? "?" },
  ];
  if (c.situacao && c.situacao.toUpperCase() !== "ATIVA") {
    return { id: "chave-cnpj", title, status: "danger", message: `A empresa que recebe o Pix está "${c.situacao}".`, details };
  }
  if (page && siteCnpjs.length && !siteCnpjs.includes(key)) {
    return {
      id: "chave-cnpj",
      title,
      status: "warning",
      message: "O CNPJ que recebe o Pix é diferente do CNPJ informado no site.",
      details,
    };
  }
  return { id: "chave-cnpj", title, status: "ok", message: `Chave pertence a ${c.razaoSocial}, empresa ativa.`, details };
}

function checkDiscounts(signals: PageSignals): CheckResult {
  const d = signals.maxDiscount;
  const details = signals.discountEvidence ? [{ label: "Encontrado", value: signals.discountEvidence }] : undefined;
  if (d !== undefined && d >= 70) {
    return {
      id: "desconto",
      title: "Descontos",
      status: "danger",
      message: `Desconto de ${d}% — preços muito abaixo do mercado são a isca mais comum de lojas falsas.`,
      details,
    };
  }
  if (d !== undefined && d >= 50) {
    return { id: "desconto", title: "Descontos", status: "warning", message: `Desconto alto de ${d}%. Compare o preço em outras lojas.`, details };
  }
  return {
    id: "desconto",
    title: "Descontos",
    status: "ok",
    message: d ? `Maior desconto encontrado: ${d}%.` : "Nenhum desconto fora do comum encontrado.",
    details,
  };
}

/* ------------------------------ orquestração ------------------------------ */

const PENALTY: Record<CheckResult["status"], number> = {
  danger: 35,
  warning: 12,
  error: 0,
  info: 0,
  ok: 0,
  skipped: 0,
};

export function computeVerdict(checks: CheckResult[]): { verdict: Verdict; score: number } {
  const structure = checks.find((c) => c.id === "estrutura");
  if (structure?.status === "danger") return { verdict: "invalido", score: 0 };
  const score = Math.max(0, 100 - checks.reduce((acc, c) => acc + PENALTY[c.status], 0));
  const dangers = checks.filter((c) => c.status === "danger").length;
  const warnings = checks.filter((c) => c.status === "warning").length;
  if (dangers >= 2 || score < 50) return { verdict: "perigo", score };
  if (dangers === 1 || warnings > 0 || score < 80) return { verdict: "atencao", score };
  return { verdict: "seguro", score };
}

export async function analyze(
  pix: PixData,
  page: PageInfo | null,
  deps: AnalyzeDeps = defaultDeps,
): Promise<AnalysisReport & { signals: PageSignals | null }> {
  const now = deps.now();
  const checks: CheckResult[] = [checkPixStructure(pix)];
  if (checks[0].status === "danger") {
    return { ...computeVerdict(checks), checks, signals: null };
  }
  checks.push(checkReceiver(pix));

  const signals = page ? analyzePageText(page.text) : null;
  const domain = page ? registrableDomain(page.hostname) : null;
  const siteCnpjs = signals?.cnpjs.slice(0, 3) ?? [];
  const keyCnpj = pix.keyType === "cnpj" ? pix.key!.replace(/\D/g, "") : null;

  const [domainResult, cnpjResults, keyResult] = await Promise.all([
    domain ? settle(deps.lookupDomain(domain)) : Promise.resolve(null),
    Promise.all(siteCnpjs.map(async (c) => [c, await settle(deps.lookupCnpj(c))] as const)),
    keyCnpj ? settle(deps.lookupCnpj(keyCnpj)) : Promise.resolve(null),
  ]);
  const cnpjMap = new Map(cnpjResults);

  if (keyResult) checks.push(checkKeyCnpj(pix, keyResult, siteCnpjs, page));

  if (!page || !signals) {
    checks.push({
      id: "pagina",
      title: "Análise do site",
      status: "skipped",
      message: "Não foi possível ler a aba atual (páginas internas do Chrome ou da loja de extensões não podem ser lidas).",
    });
    return { ...computeVerdict(checks), checks, signals };
  }

  const companies = [
    ...[...cnpjMap.values()].flatMap((r) => (r.ok && r.value ? [r.value] : [])),
    ...(keyResult?.ok && keyResult.value ? [keyResult.value] : []),
  ];
  checks.push(checkNameMatch(pix, page, companies));
  checks.push(checkDomain(page, domainResult, signals, pix, now));
  checks.push(checkSiteCnpj(signals, cnpjMap, now));
  checks.push(checkDiscounts(signals));
  if (signals.urgency.length) {
    checks.push({
      id: "urgencia",
      title: "Pressão para comprar",
      status: "warning",
      message: `A página usa gatilhos de urgência: "${signals.urgency.slice(0, 3).join('", "')}".`,
    });
  }

  return { ...computeVerdict(checks), checks, signals };
}
