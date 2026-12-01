import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "@cainho_dev/lumio-ui";
import { installChrome, jsonResponse } from "../test/chrome";
import { buildPix } from "../lib/pix";
import { draftKey, jobKey, type JobState } from "../lib/tabState";

vi.mock("../lib/page", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/page")>();
  return { ...original, decodeQrFromVisibleTab: vi.fn(), decodeQrFromFile: vi.fn() };
});

import { decodeQrFromFile, decodeQrFromVisibleTab } from "../lib/page";
import { App } from "./App";

const TAB_URL = "https://www.tecnomais.com.br/checkout";
const PIX = buildPix({ key: "contato@tecnomais.com.br", merchantName: "TECNO MAIS", merchantCity: "SAO PAULO", amount: 99.9 });
const PIX_CPF = buildPix({ key: "52998224725", merchantName: "JOAO DA SILVA", merchantCity: "RECIFE" });

const renderApp = () =>
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );

const codeField = () => screen.getByLabelText(/Código Pix/) as HTMLTextAreaElement;
const verifyButton = () => screen.getByRole("button", { name: /Verificar Pix/ });

async function typeCode(value: string) {
  await waitFor(() => expect(codeField()).toBeTruthy());
  fireEvent.change(codeField(), { target: { value } });
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get() {
      return this.textContent;
    },
  });
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("rdap")
        ? jsonResponse(200, { events: [{ eventAction: "registration", eventDate: "2005-01-01" }] })
        : jsonResponse(404),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(decodeQrFromVisibleTab).mockReset();
  vi.mocked(decodeQrFromFile).mockReset();
});

async function withWorker(opts: Parameters<typeof installChrome>[0] = {}) {
  vi.resetModules();
  const mock = installChrome({ tabUrl: TAB_URL, ...opts });
  await import("../background");
  return mock;
}

describe("popup", () => {
  it("valida o código antes de verificar", async () => {
    installChrome({ tabUrl: TAB_URL });
    renderApp();
    await typeCode("isto não é pix");
    fireEvent.click(verifyButton());
    expect(await screen.findByText(/não parece um código Pix/)).toBeTruthy();
  });

  it("verifica pelo service worker, mostra o guia e o resultado, e recomeça", async () => {
    const mock = await withWorker();
    renderApp();
    await typeCode(PIX);
    fireEvent.click(verifyButton());

    expect(await screen.findByText("Como usar este resultado")).toBeTruthy();
    expect(screen.getAllByText("TECNO MAIS").length).toBeGreaterThan(0);
    expect(screen.getByText("Código Pix")).toBeTruthy();
    expect(screen.getByText(/Pontuação de confiança/)).toBeTruthy();
    expect((mock.chrome.storage.session.data[jobKey(7)] as JobState).status).toBe("done");

    fireEvent.click(screen.getByText("Código Pix"));
    fireEvent.click(screen.getByRole("button", { name: /Nova/ }));
    await waitFor(() => expect(codeField().value).toBe(""));
    expect(mock.chrome.storage.session.data[jobKey(7)]).toBeUndefined();
  });

  it("restaura o código e o resultado salvos da aba", async () => {
    const mock = installChrome({ tabUrl: TAB_URL });
    mock.chrome.storage.session.data[draftKey(7)] = { url: TAB_URL, code: PIX_CPF };
    renderApp();
    await waitFor(() => expect(codeField().value).toBe(PIX_CPF));

    await act(async () => {
      await mock.chrome.storage.session.set({
        [jobKey(7)]: {
          id: "x",
          url: TAB_URL,
          status: "done",
          startedAt: Date.now(),
          heartbeat: Date.now(),
          pix: { merchantName: "", merchantCity: "", isDynamic: true },
          report: {
            verdict: "perigo",
            score: 10,
            checks: [{ id: "a", title: "Item", status: "danger", message: "ruim", details: [{ label: "L", value: "V" }] }],
          },
        },
      });
    });
    expect(await screen.findByText("Alto risco de golpe")).toBeTruthy();
    expect(screen.getByText("Recebedor sem nome")).toBeTruthy();
    expect(screen.getByText("Dinâmico")).toBeTruthy();
  });

  it("descarta estado salvo de outra página", async () => {
    const mock = installChrome({ tabUrl: TAB_URL });
    mock.chrome.storage.session.data[draftKey(7)] = { url: "https://outra.com", code: PIX };
    mock.chrome.storage.session.data[jobKey(7)] = { id: "x", url: "https://outra.com", status: "done" };
    renderApp();
    await waitFor(() => expect(mock.chrome.storage.session.remove).toHaveBeenCalledWith([draftKey(7), jobKey(7)]));
    expect(codeField().value).toBe("");
  });

  it("salva o rascunho digitado para a aba", async () => {
    const mock = installChrome({ tabUrl: TAB_URL });
    renderApp();
    await typeCode(PIX);
    await waitFor(() => expect(mock.chrome.storage.session.data[draftKey(7)]).toMatchObject({ url: TAB_URL, code: PIX }));
  });

  it("sem service worker, avisa para recarregar e verifica no próprio popup", async () => {
    const mock = installChrome({ tabUrl: TAB_URL, withBackground: false });
    renderApp();
    await typeCode(PIX_CPF);
    fireEvent.click(verifyButton());
    expect(await screen.findByText("Recarregue a extensão")).toBeTruthy();
    expect((await screen.findAllByText("JOAO DA SILVA")).length).toBeGreaterThan(0);
    expect((mock.chrome.storage.session.data[jobKey(7)] as JobState).status).toBe("done");
    fireEvent.click(screen.getByRole("button", { name: /Nova/ }));
    await waitFor(() => expect(mock.chrome.storage.session.data[jobKey(7)]).toBeUndefined());
  });

  it("fora da extensão roda localmente", async () => {
    renderApp();
    await typeCode(PIX);
    fireEvent.click(verifyButton());
    expect(await screen.findByText("Como usar este resultado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Nova/ }));
  });

  it("mostra análise em andamento e detecta interrupção", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mock = installChrome({ tabUrl: TAB_URL });
    mock.chrome.storage.session.data[jobKey(7)] = {
      id: "r",
      url: TAB_URL,
      status: "running",
      startedAt: Date.now(),
      heartbeat: Date.now(),
    };
    renderApp();
    expect(await screen.findByText(/Pode fechar o popup/)).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(await screen.findByText("A verificação foi interrompida")).toBeTruthy();
    vi.useRealTimers();
  });

  it("mostra erro da verificação", async () => {
    const mock = installChrome({ tabUrl: TAB_URL });
    mock.chrome.storage.session.data[jobKey(7)] = { id: "e", url: TAB_URL, status: "error", error: "falhou geral", heartbeat: 0 };
    renderApp();
    expect(await screen.findByText("falhou geral")).toBeTruthy();
  });

  it("erro ao iniciar a verificação é exibido", async () => {
    const mock = installChrome({ tabUrl: TAB_URL });
    mock.chrome.runtime.getManifest.mockImplementation(() => {
      throw new Error("manifest quebrado");
    });
    renderApp();
    await typeCode(PIX);
    fireEvent.click(verifyButton());
    expect(await screen.findByText(/Não foi possível iniciar a verificação: manifest quebrado/)).toBeTruthy();
  });
});

describe("entradas de QR Code", () => {
  beforeEach(() => {
    installChrome({ tabUrl: TAB_URL });
  });

  it("lê um Pix da tela", async () => {
    vi.mocked(decodeQrFromVisibleTab).mockResolvedValue(PIX);
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: /Ler QR da tela/ }));
    expect(await screen.findByText("QR Code lido na tela.")).toBeTruthy();
    expect(codeField().value).toBe(PIX);
  });

  it("explica QR que não é Pix e permite fechar o aviso", async () => {
    vi.mocked(decodeQrFromVisibleTab).mockResolvedValue("https://login.tecnomais.com.br/entrar");
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: /Ler QR da tela/ }));
    expect(await screen.findByText("Este QR Code não é um Pix")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar alerta" }));
    await waitFor(() => expect(screen.queryByText("Este QR Code não é um Pix")).toBeNull());
  });

  it("avisa quando não encontra QR ou a captura falha", async () => {
    vi.mocked(decodeQrFromVisibleTab).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("sem permissão"));
    renderApp();
    const btn = await screen.findByRole("button", { name: /Ler QR da tela/ });
    fireEvent.click(btn);
    expect(await screen.findByText("Nenhum QR Code encontrado na tela.")).toBeTruthy();
    fireEvent.click(btn);
    expect(await screen.findByText(/Não foi possível capturar a tela: sem permissão/)).toBeTruthy();
  });

  it("lê imagem enviada e imagem colada", async () => {
    vi.mocked(decodeQrFromFile).mockResolvedValueOnce(PIX).mockRejectedValueOnce(new Error("ruim"));
    const { container } = renderApp();
    await waitFor(() => expect(codeField()).toBeTruthy());
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: /Enviar imagem/ }));
    fireEvent.change(input, { target: { files: [new File(["x"], "qr.png", { type: "image/png" })] } });
    expect(await screen.findByText("QR Code lido na imagem.")).toBeTruthy();

    fireEvent.paste(codeField(), { clipboardData: { files: [new File(["x"], "qr.png", { type: "image/png" })] } });
    expect(await screen.findByText("Não foi possível abrir essa imagem.")).toBeTruthy();
    fireEvent.paste(codeField(), { clipboardData: { files: [] } });
  });

  it("sugere o código Pix encontrado na página", async () => {
    const holder = document.createElement("textarea");
    holder.value = PIX;
    holder.textContent = PIX;
    document.body.appendChild(holder);
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: /Usar este código/ }));
    await waitFor(() => expect(codeField().value).toBe(PIX));
    holder.remove();
  });
});
