import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheGet, cacheSet } from "./cache";
import { installChrome } from "../test/chrome";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("cache em memória (fora da extensão)", () => {
  it("guarda, lê e expira", async () => {
    vi.useFakeTimers();
    await cacheSet("mem:a", { x: 1 }, 1000);
    expect(await cacheGet("mem:a")).toEqual({ x: 1 });
    vi.advanceTimersByTime(1001);
    expect(await cacheGet("mem:a")).toBeUndefined();
    expect(await cacheGet("mem:nada")).toBeUndefined();
  });
});

describe("cache em chrome.storage.local", () => {
  it("usa o storage da extensão e expira", async () => {
    const { chrome } = installChrome();
    await cacheSet("ext:a", null, 1000);
    expect(chrome.storage.local.data["ext:a"]).toMatchObject({ v: null });
    expect(await cacheGet("ext:a")).toBeNull();
    chrome.storage.local.data["ext:a"] = { v: 1, exp: Date.now() - 1 };
    expect(await cacheGet("ext:a")).toBeUndefined();
    await Promise.resolve();
    expect(chrome.storage.local.remove).toHaveBeenCalledWith("ext:a");
  });

  it("tolera falhas do storage", async () => {
    const { chrome } = installChrome();
    chrome.storage.local.get.mockRejectedValueOnce(new Error("falhou"));
    chrome.storage.local.set.mockRejectedValueOnce(new Error("quota"));
    expect(await cacheGet("ext:b")).toBeUndefined();
    await expect(cacheSet("ext:b", 1, 1000)).resolves.toBeUndefined();
  });
});
