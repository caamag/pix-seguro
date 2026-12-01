import { useCallback, useEffect, useRef, useState } from "react";
import { analyze } from "../lib/analyze";
import { getActiveTab, readActivePage, type ExtractedPage } from "../lib/page";
import { parsePix } from "../lib/pix";
import type { QrClassification } from "../lib/qrContent";
import {
  draftKey,
  jobKey,
  readTabState,
  sameUrl,
  STALE_MS,
  type BackgroundMessage,
  type DraftState,
  type JobState,
} from "../lib/tabState";

const inExtension = () => typeof chrome !== "undefined" && !!chrome.runtime?.id && !!chrome.storage?.session;

/**
 * Liga o popup ao estado salvo da aba ativa: rascunho (código/QR) e análise
 * feita pelo service worker. Fora da extensão (prévia no navegador) roda tudo localmente.
 */
export function useTabSession() {
  const [tab, setTab] = useState<chrome.tabs.Tab>();
  const [page, setPage] = useState<ExtractedPage | null | undefined>(undefined);
  const [code, setCodeState] = useState("");
  const [qrInfo, setQrInfoState] = useState<QrClassification>();
  const [job, setJob] = useState<JobState>();
  const [restored, setRestored] = useState(false);
  const [now, setNow] = useState(Date.now());
  const draftTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Carrega aba, página e estado salvo.
  useEffect(() => {
    let off: (() => void) | undefined;
    (async () => {
      const t = await getActiveTab();
      setTab(t);
      readActivePage().then(setPage);
      if (!t?.id || !inExtension()) {
        setRestored(true);
        return;
      }
      const { draft, job: saved } = await readTabState(t.id);
      const stale: string[] = [];
      if (draft && sameUrl(draft.url, t.url)) {
        setCodeState(draft.code);
        setQrInfoState(draft.qrInfo);
      } else if (draft) stale.push(draftKey(t.id));
      if (saved && sameUrl(saved.url, t.url)) setJob(saved);
      else if (saved) stale.push(jobKey(t.id));
      if (stale.length) void chrome.storage.session.remove(stale);
      setRestored(true);

      const key = jobKey(t.id);
      const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === "session" && key in changes) setJob(changes[key].newValue as JobState | undefined);
      };
      chrome.storage.onChanged.addListener(listener);
      off = () => chrome.storage.onChanged.removeListener(listener);
    })();
    return () => off?.();
  }, []);

  // Relógio para detectar análises interrompidas.
  const busy = job?.status === "running";
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setNow(Date.now()), 3000);
    return () => clearInterval(id);
  }, [busy]);
  const interrupted = !!busy && now - (job?.heartbeat ?? 0) > STALE_MS;

  const persistDraft = useCallback(
    (next: Partial<DraftState>) => {
      if (!tab?.id || !tab.url || !inExtension()) return;
      const tabId = tab.id;
      const url = tab.url;
      clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(async () => {
        const key = draftKey(tabId);
        const prev = ((await chrome.storage.session.get(key))[key] as DraftState | undefined) ?? { url, code: "" };
        await chrome.storage.session.set({ [key]: { ...prev, url, ...next } });
      }, 250);
    },
    [tab],
  );

  const setCode = (value: string) => {
    setCodeState(value);
    persistDraft({ code: value });
  };
  const setQrInfo = (value: QrClassification | undefined) => {
    setQrInfoState(value);
    persistDraft({ qrInfo: value });
  };

  /** O service worker não responde (ex.: extensão atualizada sem recarregar em chrome://extensions). */
  const [workerMissing, setWorkerMissing] = useState(false);

  async function sendToWorker(msg: BackgroundMessage): Promise<boolean> {
    // O manifest carregado no Chrome só muda ao recarregar a extensão; se não tem "background", não há worker.
    if (!chrome.runtime.getManifest().background) return false;
    try {
      await chrome.runtime.sendMessage(msg);
      return true;
    } catch {
      return false;
    }
  }

  async function runLocally(url: string, current: ExtractedPage | null) {
    const base: JobState = { id: `local-${Date.now()}`, url, status: "running", startedAt: Date.now(), heartbeat: Date.now() };
    setJob(base);
    try {
      const pix = parsePix(code);
      const { checks, verdict, score } = await analyze(pix, current);
      const done: JobState = { ...base, status: "done", pix, report: { checks, verdict, score }, heartbeat: Date.now() };
      setJob(done);
      if (tab?.id && inExtension()) await chrome.storage.session.set({ [jobKey(tab.id)]: done });
    } catch (e) {
      setJob({ ...base, status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function start() {
    const current = (await readActivePage()) ?? null;
    setPage(current);
    const url = tab?.url ?? location.href;

    if (tab?.id && inExtension()) {
      const ok = await sendToWorker({ type: "start", tabId: tab.id, url, code, page: current });
      if (ok) {
        setWorkerMissing(false);
        return;
      }
      setWorkerMissing(true);
    }
    // Sem service worker (ou prévia fora da extensão): roda no próprio popup.
    await runLocally(url, current);
  }

  async function clear() {
    setCodeState("");
    setQrInfoState(undefined);
    setJob(undefined);
    if (tab?.id && inExtension()) {
      clearTimeout(draftTimer.current);
      const ok = await sendToWorker({ type: "clear", tabId: tab.id });
      if (!ok) await chrome.storage.session.remove([jobKey(tab.id), draftKey(tab.id)]);
    }
  }

  return { tab, page, code, setCode, qrInfo, setQrInfo, job, interrupted, restored, workerMissing, start, clear };
}
