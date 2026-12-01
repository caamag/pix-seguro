import { registrableDomain } from "./services";

export interface QrClassification {
  kind: "pix" | "url" | "text";
  /** Para kind "url": host do link e domínio registrável. */
  host?: string;
  domain?: string;
  /** O link aponta para o mesmo domínio da aba aberta? */
  sameSite?: boolean;
  intent: "info" | "warning" | "danger";
  title: string;
  message: string;
}

/** Explica o que é um QR Code que não contém um Pix copia e cola. */
export function classifyQr(content: string, pageHostname?: string): QrClassification {
  const text = content.trim();
  if (text.startsWith("000201")) {
    return { kind: "pix", intent: "info", title: "QR Code Pix", message: "Código Pix lido." };
  }

  let url: URL | null = null;
  try {
    url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? new URL(text) : null;
  } catch {
    url = null;
  }

  if (url && /^https?:$/.test(url.protocol)) {
    const domain = registrableDomain(url.hostname) ?? url.hostname;
    const pageDomain = pageHostname ? (registrableDomain(pageHostname) ?? pageHostname) : undefined;
    const sameSite = pageDomain ? pageDomain === domain : undefined;
    const base = {
      kind: "url" as const,
      host: url.hostname,
      domain,
      sameSite,
      title: "Este QR Code não é um Pix",
    };
    if (url.protocol === "http:") {
      return {
        ...base,
        intent: "danger",
        message: `É um link sem criptografia (http) para ${url.hostname}. Não abra nem informe dados nele.`,
      };
    }
    if (sameSite === false) {
      return {
        ...base,
        intent: "warning",
        message: `É um link para ${url.hostname}, um domínio diferente do site aberto (${pageHostname}). Desconfie se ele pedir login, dados ou pagamento.`,
      };
    }
    return {
      ...base,
      intent: "info",
      message: `É um link para ${url.hostname}${
        sameSite ? ", do mesmo site que está aberto" : ""
      } — provavelmente para continuar algo no celular (login, verificação de identidade ou app). Não há Pix para verificar.`,
    };
  }

  return {
    kind: "text",
    intent: "info",
    title: "Este QR Code não é um Pix",
    message: `O QR Code contém um texto que não é um código Pix: "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}".`,
  };
}
