import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";

function stubMatchMedia(initial: boolean) {
  const listeners: (() => void)[] = [];
  const mq = {
    matches: initial,
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("matchMedia", vi.fn(() => mq));
  return {
    set(dark: boolean) {
      mq.matches = dark;
      listeners.forEach((l) => l());
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("main", () => {
  it("monta o popup e acompanha o tema do sistema", async () => {
    const media = stubMatchMedia(true);
    document.body.innerHTML = '<div id="root"></div>';
    await act(async () => {
      await import("./main");
    });
    await waitFor(() => expect(screen.getByText("Pix Seguro")).toBeTruthy());
    act(() => media.set(false));
    expect(screen.getByText("Pix Seguro")).toBeTruthy();
  });
});
