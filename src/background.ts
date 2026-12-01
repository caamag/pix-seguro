/**
 * Service worker da extensão. Executa as verificações (RDAP e CNPJ) fora do popup,
 * para que continuem rodando mesmo se o popup for fechado.
 * O resultado fica salvo por aba em chrome.storage.session.
 */
import { analyze } from "./lib/analyze";
import { parsePix } from "./lib/pix";
import { draftKey, jobKey, type BackgroundMessage, type JobState, type StartJobMessage } from "./lib/tabState";

const controllers = new Map<number, AbortController>();

async function writeJob(tabId: number, job: JobState) {
  // Só grava se este ainda for o job atual da aba (o usuário pode ter recomeçado).
  const current = (await chrome.storage.session.get(jobKey(tabId)))[jobKey(tabId)] as JobState | undefined;
  if (current && current.id !== job.id) return false;
  await chrome.storage.session.set({ [jobKey(tabId)]: { ...job, heartbeat: Date.now() } });
  return true;
}

async function runJob(msg: StartJobMessage) {
  const { tabId, page } = msg;
  controllers.get(tabId)?.abort();
  const ctrl = new AbortController();
  controllers.set(tabId, ctrl);

  const job: JobState = {
    id: crypto.randomUUID(),
    url: msg.url,
    status: "running",
    startedAt: Date.now(),
    heartbeat: Date.now(),
  };
  await chrome.storage.session.set({ [jobKey(tabId)]: job });

  // Chamadas periódicas a APIs da extensão mantêm o service worker vivo
  // e servem de "sinal de vida" para o popup.
  const keepAlive = setInterval(() => void writeJob(tabId, job), 15_000);

  try {
    const pix = parsePix(msg.code);
    const { checks, verdict, score } = await analyze(pix, page);
    if (ctrl.signal.aborted) return;
    await writeJob(tabId, { ...job, pix, report: { checks, verdict, score }, status: "done" });
  } catch (e) {
    if (ctrl.signal.aborted) return;
    await writeJob(tabId, { ...job, status: "error", error: e instanceof Error ? e.message : String(e) });
  } finally {
    clearInterval(keepAlive);
    if (controllers.get(tabId) === ctrl) controllers.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((msg: BackgroundMessage, _sender, sendResponse) => {
  if (msg.type === "start") {
    void runJob(msg);
    sendResponse({ ok: true });
  } else if (msg.type === "clear") {
    controllers.get(msg.tabId)?.abort();
    controllers.delete(msg.tabId);
    void chrome.storage.session.remove([jobKey(msg.tabId), draftKey(msg.tabId)]).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

// Limpa o estado de abas fechadas.
chrome.tabs.onRemoved.addListener((tabId) => {
  controllers.get(tabId)?.abort();
  controllers.delete(tabId);
  void chrome.storage.session.remove([jobKey(tabId), draftKey(tabId)]);
});
