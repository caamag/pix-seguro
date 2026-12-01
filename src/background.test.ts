import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installChrome, jsonResponse } from "./test/chrome";
import { buildPix } from "./lib/pix";
import { draftKey, jobKey, readTabState, sameUrl, type JobState } from "./lib/tabState";

const page = {
  url: "https://www.tecnomais.com.br/checkout",
  hostname: "www.tecnomais.com.br",
  title: "Tecno Mais",
  headings: [],
  text: "Tecno Mais. Pague com cartão.",
  pixCandidates: [],
};
const code = buildPix({ key: "contato@tecnomais.com.br", merchantName: "TECNO MAIS", merchantCity: "SP" });

async function waitFor<T>(fn: () => T | undefined, ms = 3000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
}

let mock: ReturnType<typeof installChrome>;

beforeEach(async () => {
  vi.resetModules();
  mock = installChrome();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("rdap")
        ? jsonResponse(200, { events: [{ eventAction: "registration", eventDate: "2005-01-01" }] })
        : jsonResponse(404),
    ),
  );
  await import("./background");
});

afterEach(() => vi.unstubAllGlobals());

const jobOf = (tabId: number) => mock.chrome.storage.session.data[jobKey(tabId)] as JobState | undefined;

describe("service worker", () => {
  it("roda a análise e salva o resultado da aba", async () => {
    await expect(mock.chrome.runtime.sendMessage({ type: "start", tabId: 7, url: page.url, code, page })).resolves.toEqual({
      ok: true,
    });
    const job = await waitFor(() => (jobOf(7)?.status === "done" ? jobOf(7) : undefined));
    expect(job.report?.verdict).toBeDefined();
    expect(job.pix?.merchantName).toBe("TECNO MAIS");
    expect((await readTabState(7)).job?.id).toBe(job.id);
  });

  it("registra erro quando o código é inválido", async () => {
    await mock.chrome.runtime.sendMessage({ type: "start", tabId: 8, url: page.url, code: "xyz", page: null });
    const job = await waitFor(() => (jobOf(8)?.status === "error" ? jobOf(8) : undefined));
    expect(job.error).toMatch(/copia e cola/);
  });

  it("clear e fechamento de aba apagam o estado", async () => {
    mock.chrome.storage.session.data[draftKey(9)] = { url: "x", code: "1" };
    mock.chrome.storage.session.data[jobKey(9)] = { id: "a" };
    await expect(mock.chrome.runtime.sendMessage({ type: "clear", tabId: 9 })).resolves.toEqual({ ok: true });
    expect(jobOf(9)).toBeUndefined();

    mock.chrome.storage.session.data[jobKey(10)] = { id: "b" };
    mock.onRemoved.listeners.forEach((l) => l(10));
    await waitFor(() => (jobOf(10) === undefined ? true : undefined));
  });

  it("não sobrescreve um job mais novo da mesma aba", async () => {
    mock.chrome.storage.session.set.mockImplementationOnce(async (items: Record<string, unknown>) => {
      mock.chrome.storage.session.data[jobKey(11)] = { ...(items[jobKey(11)] as object), id: "outro" };
    });
    await mock.chrome.runtime.sendMessage({ type: "start", tabId: 11, url: page.url, code, page });
    await new Promise((r) => setTimeout(r, 200));
    expect(jobOf(11)?.id).toBe("outro");
  });

  it("um novo start cancela o anterior da mesma aba", async () => {
    await mock.chrome.runtime.sendMessage({ type: "start", tabId: 12, url: page.url, code, page });
    await mock.chrome.runtime.sendMessage({ type: "start", tabId: 12, url: page.url, code: "invalido", page: null });
    const job = await waitFor(() => (jobOf(12)?.status === "error" ? jobOf(12) : undefined));
    expect(job.error).toBeDefined();
  });

  it("ignora mensagens desconhecidas", () => {
    const results = mock.onMessage.listeners.map((l) => l({ type: "outro" }, {}, () => {}));
    expect(results).toEqual([false]);
  });
});

describe("sameUrl", () => {
  it("ignora âncoras", () => {
    expect(sameUrl("https://a.com/x#1", "https://a.com/x")).toBe(true);
    expect(sameUrl(undefined, "https://a.com")).toBe(false);
  });
});
