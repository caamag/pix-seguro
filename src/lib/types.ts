export type CheckStatus = "ok" | "info" | "warning" | "danger" | "error" | "skipped";

export interface CheckDetail {
  label: string;
  value: string;
}

export interface CheckResult {
  id: string;
  title: string;
  status: CheckStatus;
  message: string;
  details?: CheckDetail[];
}

/** Informações extraídas da aba aberta pelo script injetado. */
export interface PageInfo {
  url: string;
  hostname: string;
  title: string;
  siteName?: string;
  description?: string;
  headings: string[];
  text: string;
}

export interface CnpjInfo {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string;
  situacao?: string;
  dataInicioAtividade?: string;
  municipio?: string;
  uf?: string;
  atividade?: string;
  /** API que respondeu (BrasilAPI, Minha Receita, CNPJ.ws). */
  source?: string;
}

export type Verdict = "seguro" | "atencao" | "perigo" | "invalido";

export interface AnalysisReport {
  verdict: Verdict;
  score: number;
  checks: CheckResult[];
}
