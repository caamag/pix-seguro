import { vi } from "vitest";

type Listener = (...args: any[]) => any;

function createEvent() {
  const listeners: Listener[] = [];
  return {
    listeners,
    addListener: vi.fn((fn: Listener) => listeners.push(fn)),
    removeListener: vi.fn((fn: Listener) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    }),
  };
}

export interface ChromeMockOptions {
  tabId?: number;
  tabUrl?: string;
  withBackground?: boolean;
  screenshot?: string;
  executeScriptError?: boolean;
}

export function createChromeMock(opts: ChromeMockOptions = {}) {
  const onChanged = createEvent();
  const onMessage = createEvent();
  const onRemoved = createEvent();

  const area = (name: "local" | "session") => {
    const data: Record<string, unknown> = {};
    return {
      data,
      get: vi.fn(async (keys: string | string[]) => {
        const list = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
          data[k] = structuredClone(v);
        }
        onChanged.listeners.forEach((l) => l(changes, name));
      }),
      remove: vi.fn(async (keys: string | string[]) => {
        const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          changes[k] = { oldValue: data[k], newValue: undefined };
          delete data[k];
        }
        onChanged.listeners.forEach((l) => l(changes, name));
      }),
    };
  };

  const tab = { id: opts.tabId ?? 7, url: opts.tabUrl ?? "https://www.tecnomais.com.br/checkout", active: true };

  const chromeMock = {
    runtime: {
      id: "test-extension",
      getManifest: vi.fn(() => (opts.withBackground === false ? {} : { background: { service_worker: "background.js" } })),
      onMessage,
      sendMessage: vi.fn(async (msg: unknown) => {
        if (!onMessage.listeners.length) throw new Error("Could not establish connection. Receiving end does not exist.");
        return new Promise((resolve) => {
          let responded = false;
          const respond = (r: unknown) => {
            responded = true;
            resolve(r);
          };
          const keepOpen = onMessage.listeners.some((l) => l(msg, {}, respond) === true);
          if (!keepOpen && !responded) resolve(undefined);
        });
      }),
    },
    storage: { local: area("local"), session: area("session"), onChanged },
    tabs: {
      query: vi.fn(async () => [tab]),
      captureVisibleTab: vi.fn(async () => opts.screenshot ?? "data:image/png;base64,AAAA"),
      onRemoved,
    },
    scripting: {
      executeScript: vi.fn(async ({ func }: { func: () => unknown }) => {
        if (opts.executeScriptError) throw new Error("Cannot access contents of the page");
        return [{ result: func() }];
      }),
    },
  };

  return { chrome: chromeMock, tab, onMessage, onRemoved, onChanged };
}

export function installChrome(opts: ChromeMockOptions = {}) {
  const mock = createChromeMock(opts);
  vi.stubGlobal("chrome", mock.chrome);
  return mock;
}

export const jsonResponse = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
