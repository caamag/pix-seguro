import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { decodeQrFromFile, decodeQrFromVisibleTab, getActiveTab, readActivePage } from "./page";
import { buildPix } from "./pix";
import { installChrome } from "../test/chrome";

const PIX = buildPix({ key: "contato@loja.com.br", merchantName: "LOJA DO ZE", merchantCity: "SAO PAULO" });

function qrImageData(text: string, scale = 4, margin = 4) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const size = (n + margin * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (qr.modules.get(y, x))
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const i = (((y + margin) * scale + dy) * size + (x + margin) * scale + dx) * 4;
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
  return { data, size };
}

function stubImageAndCanvas(image: { data: Uint8ClampedArray; size: number } | null, opts: { failLoad?: boolean } = {}) {
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = image?.size ?? 10;
    naturalHeight = image?.size ?? 10;
    set src(_v: string) {
      setTimeout(() => (opts.failLoad ? this.onerror?.() : this.onload?.()), 0);
    }
  }
  vi.stubGlobal("Image", FakeImage);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          if (image && w === image.size && h === image.size) return { data: image.data, width: w, height: h };
          return { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h };
        },
      }) as unknown as CanvasRenderingContext2D,
  );
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get() {
      return this.textContent;
    },
  });
  URL.createObjectURL = vi.fn(() => "blob:fake");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("readActivePage", () => {
  it("extrai título, metadados, textos e códigos Pix da página", async () => {
    installChrome({ tabUrl: "https://loja.com.br/checkout" });
    document.head.innerHTML =
      '<meta property="og:site_name" content="Loja Exemplo"><meta name="description" content="Eletrônicos">';
    document.title = "Loja Exemplo";
    document.body.innerHTML = `<h1>Finalizar compra</h1><p>Total R$ 10,00</p>
      <textarea>${PIX}</textarea><button data-clipboard-text="${PIX}">Copiar</button><input value="nada">`;
    const page = await readActivePage();
    expect(page).toMatchObject({
      title: "Loja Exemplo",
      siteName: "Loja Exemplo",
      description: "Eletrônicos",
      headings: ["Finalizar compra"],
      pixCandidates: [PIX],
    });
    expect(page?.text).toContain("Total R$ 10,00");
  });

  it("retorna null para páginas internas, erros e fora da extensão", async () => {
    installChrome({ tabUrl: "chrome://extensions" });
    expect(await readActivePage()).toBeNull();
    installChrome({ executeScriptError: true });
    expect(await readActivePage()).toBeNull();
    vi.unstubAllGlobals();
    expect(await getActiveTab()).toBeUndefined();
    expect(await readActivePage()).toBeNull();
  });
});

describe("leitura de QR Code", () => {
  it("decodifica um QR Code de arquivo", async () => {
    stubImageAndCanvas(qrImageData(PIX));
    expect(await decodeQrFromFile(new Blob(["x"]))).toBe(PIX);
  });

  it("decodifica um QR Code do print da aba", async () => {
    installChrome();
    stubImageAndCanvas(qrImageData("https://exemplo.com"));
    expect(await decodeQrFromVisibleTab()).toBe("https://exemplo.com");
  });

  it("retorna null quando não há QR ou o canvas não existe", async () => {
    stubImageAndCanvas(null);
    expect(await decodeQrFromFile(new Blob(["x"]))).toBeNull();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(await decodeQrFromFile(new Blob(["x"]))).toBeNull();
  });

  it("rejeita imagens inválidas", async () => {
    stubImageAndCanvas(null, { failLoad: true });
    await expect(decodeQrFromFile(new Blob(["x"]))).rejects.toThrow("Imagem inválida");
  });
});
