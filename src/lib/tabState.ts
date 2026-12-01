import type { ExtractedPage } from "./page";
import type { PixData } from "./pix";
import type { QrClassification } from "./qrContent";
import type { AnalysisReport } from "./types";

export interface DraftState {
  url: string;
  code: string;
  qrInfo?: QrClassification;
}

export interface JobState {
  id: string;
  url: string;
  status: "running" | "done" | "error";
  startedAt: number;
  heartbeat: number;
  error?: string;
  pix?: PixData;
  report?: AnalysisReport;
}

export interface StartJobMessage {
  type: "start";
  tabId: number;
  url: string;
  code: string;
  page: ExtractedPage | null;
}
export interface ClearJobMessage {
  type: "clear";
  tabId: number;
}
export type BackgroundMessage = StartJobMessage | ClearJobMessage;

export const draftKey = (tabId: number) => `draft:${tabId}`;
export const jobKey = (tabId: number) => `job:${tabId}`;

export const STALE_MS = 45_000;

export const sameUrl = (a?: string, b?: string) => !!a && !!b && a.split("#")[0] === b.split("#")[0];

export async function readTabState(tabId: number) {
  const draftK = draftKey(tabId);
  const jobK = jobKey(tabId);
  const data = await chrome.storage.session.get([draftK, jobK]);
  return { draft: data[draftK] as DraftState | undefined, job: data[jobK] as JobState | undefined };
}
