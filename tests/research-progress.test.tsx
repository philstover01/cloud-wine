import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResearchProgress } from "@/components/ResearchProgress";
import type { ResearchProgress as Progress } from "@/lib/research/progress";

const progress = (changes: Partial<Progress> = {}): Progress => ({
  total: 87,
  researched: 12,
  failed: 0,
  waiting: 75,
  paused: null,
  ...changes,
});

type Call = { url: string; method: string };

/** Answers each request with the next reply in line; the last reply repeats. */
function stubApi(...replies: ((Progress & { signIn?: boolean }) | "fails")[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET" });
      const reply = replies.length > 1 ? replies.shift()! : replies[0];
      if (reply === "fails") throw new Error("offline");
      return { ok: true, status: 200, json: async () => reply };
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("research progress", () => {
  it("says how many wines are researched while research is under way", async () => {
    stubApi(progress());
    render(<ResearchProgress />);

    expect(await screen.findByRole("status")).toHaveTextContent("12 of 87 researched");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows nothing when no research is waiting, or when the answer does not arrive", async () => {
    const calls = stubApi(progress({ researched: 87, waiting: 0 }));
    const { container, unmount } = render(<ResearchProgress />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
    unmount();

    const failing = stubApi("fails");
    const second = render(<ResearchProgress />);
    await waitFor(() => expect(failing).toHaveLength(1));
    expect(second.container).toBeEmptyDOMElement();
  });

  it("keeps up as the research goes on, and goes away when it is done", async () => {
    vi.useFakeTimers();
    const calls = stubApi(progress(), progress({ researched: 13, waiting: 74 }), progress({ researched: 87, waiting: 0 }));
    render(<ResearchProgress pollMs={1000} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("status")).toHaveTextContent("12 of 87 researched");

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole("status")).toHaveTextContent("13 of 87 researched");

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Nothing is waiting, so it stops asking.
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(calls).toHaveLength(3);
  });

  it("says why research is paused and offers to try again now", async () => {
    const calls = stubApi(progress({ paused: { reason: "sign_in", until: "2026-12-01T20:15:00.000Z" } }), progress());
    render(<ResearchProgress />);

    expect(await screen.findByRole("status")).toHaveTextContent("12 of 87 researched · paused");
    expect(screen.getByText(/sign in again on the computer that runs Cloud Wine/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again now" }));

    await waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument());
    expect(calls.at(-1)).toEqual({ url: "/api/research/resume", method: "POST" });
    expect(screen.getByRole("status")).toHaveTextContent(/^12 of 87 researched$/);
  });

  it("tells a person who has not signed in with ChatGPT that research is off for them", async () => {
    const paused = { reason: "sign_in" as const, until: "2026-12-01T20:15:00.000Z" };
    // The reply to "Try again now" does not say who asked; what was known about them is kept.
    stubApi({ ...progress({ paused }), signIn: true }, progress({ paused }));
    render(<ResearchProgress />);

    const words = "Research is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine.";
    expect(await screen.findByText(words)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again now" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again now" })).toBeEnabled());
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});
