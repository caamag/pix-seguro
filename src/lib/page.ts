import jsQR from "jsqr";
import type { PageInfo } from "./types";

export interface ExtractedPage extends PageInfo {
  /** Códigos Pix copia e cola encontrados no texto ou em campos da página. */
  pixCandidates: string[];
}

/**
 * Executada DENTRO da aba (via chrome.scripting). Precisa ser autocontida:
 * não pode usar nada de fora desta função.
 */
function extractFromPage(): ExtractedPage {
  const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content?.trim() || undefined;
  const text = (document.body?.innerText ?? "").slice(0, 150_000);
  const fieldValues = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"))
    .map((el) => el.value)
    .filter((v) => v && v.includes("000201"));
  const dataAttrs = Array.from(document.querySelectorAll("[data-clipboard-text],[data-pix],[data-code]")).map(
    (el) => el.getAttribute("data-clipboard-text") || el.getAttribute("data-pix") || el.getAttribute("data-code") || "",
  );
  const pixRe = /000201[\s\S]*?6304[0-9A-Fa-f]{4}/g;
  const candidates = new Set<string>();
  for (const src of [text, ...fieldValues, ...dataAttrs]) {
    for (const m of src.replace(/\s+/g, "").matchAll(pixRe)) candidates.add(m[0]);
  }
  return {
    url: location.href,
    hostname: location.hostname,
    title: document.title,
    siteName: meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]'),
    description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
    headings: Array.from(document.querySelectorAll("h1")).map((h) => h.textContent?.trim() ?? "").filter(Boolean).slice(0, 5),
    text,
    pixCandidates: [...candidates].slice(0, 5),
  };
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  if (typeof chrome === "undefined" || !chrome.tabs) return undefined;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** Lê o conteúdo da aba ativa. Retorna null em páginas protegidas (chrome://, Web Store…). */
export async function readActivePage(): Promise<ExtractedPage | null> {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) return null;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractFromPage });
    return (res?.result as ExtractedPage) ?? null;
  } catch {
    return null;
  }
}

/* --------------------------------- QR Code --------------------------------- */

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Imagem inválida"));
    img.src = src;
  });
}

function decodeImage(img: HTMLImageElement, maxSide = 1600): string | null {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  return jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

/** Decodifica um QR Code a partir de um arquivo de imagem (upload ou colado). */
export async function decodeQrFromFile(file: Blob): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    return decodeImage(await loadImage(url));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Tira um print da área visível da aba e procura um QR Code nele. */
export async function decodeQrFromVisibleTab(): Promise<string | null> {
  const dataUrl = await chrome.tabs.captureVisibleTab({ format: "png" });
  const img = await loadImage(dataUrl);
  // Tenta na resolução cheia e depois reduzida (QRs grandes decodificam melhor reduzidos).
  return decodeImage(img, 4000) ?? decodeImage(img, 1200);
}
