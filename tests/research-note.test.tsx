import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { AddedResearch, WineResearchNote } from "@/components/ResearchNote";
import type { ResearchEntry, ResearchReport } from "@/lib/research/report";

// Invented for these tests.
const found: ResearchEntry = {
  id: 7,
  readyFrom: 2024,
  peak: 2030,
  drinkBy: 2036,
  rung: 2,
  confidence: "medium",
  reason: "Keeps well in most years.",
  sources: [],
  createdAt: "2026-12-03T18:00:00.000Z",
};

const report = (changes: Partial<ResearchReport> = {}): ResearchReport => ({
  status: null,
  researching: false,
  state: "none",
  paused: null,
  window: { readyFrom: null, peak: null, drinkBy: null },
  own: { readyFrom: false, peak: false, drinkBy: false },
  research: null,
  history: [],
  ...changes,
});
const queued = report({ state: "queued", researching: true });
const running = report({ state: "running", researching: true });
const failed = report({ state: "failed" });
const done = report({
  state: "done",
  status: "ready",
  window: { readyFrom: 2024, peak: 2030, drinkBy: 2036 },
  research: found,
  history: [found],
});

type Call = { url: string; method: string };

/** Answers each request with the next reply in line; the last reply repeats. */
function stubApi(...replies: (ResearchReport | "fails")[]) {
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
  router.refresh.mockReset();
  vi.unstubAllGlobals();
});

const status = () => screen.getByRole("status");

describe("research on the after-add screen", () => {
  it("says it is researching, then shows the window, confidence and reason when it lands, with no reload", async () => {
    const calls = stubApi(queued, running, running, done);
    render(<AddedResearch wineId={12} pollMs={40} />);

    // Queued, then running, then done: each state is shown as it is reported.
    await waitFor(() => {
      expect(status()).toHaveAttribute("data-research", "queued");
      expect(status()).toHaveTextContent("Researching… other wines are ahead of this one");
    });
    await waitFor(() => {
      expect(status()).toHaveAttribute("data-research", "running");
      expect(status()).toHaveTextContent("Researching… about a minute");
    });

    expect(await screen.findByText("At its best around 2030")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText(/Confidence: Medium/)).toHaveTextContent("●●○");
    expect(screen.getByText("Keeps well in most years.")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(calls.every((call) => call.url === "/api/wines/12/research" && call.method === "GET")).toBe(true);

    // Once the answer is in, it stops asking.
    const asked = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toHaveLength(asked);
  });

  it("shows the window at once for a wine that was already researched", async () => {
    const calls = stubApi(done);
    render(<AddedResearch wineId={3} pollMs={5} />);
    expect(await screen.findByText("At its best around 2030")).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it("says plainly when the research failed, and tries again when asked", async () => {
    const calls = stubApi(failed, running, done);
    render(<AddedResearch wineId={12} pollMs={5} />);

    await waitFor(() => expect(status()).toHaveAttribute("data-research", "failed"));
    expect(status()).toHaveTextContent("The research did not work.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("At its best around 2030")).toBeInTheDocument();
    expect(calls[1]).toEqual({ url: "/api/wines/12/research", method: "POST" });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says why research has stopped while the queue is paused", async () => {
    stubApi(report({ state: "paused", paused: "sign_in" }));
    render(<AddedResearch wineId={12} pollMs={1000} />);
    await waitFor(() => expect(status()).toHaveAttribute("data-research", "paused"));
    expect(status()).toHaveTextContent("waiting for someone to sign in again");
    expect(screen.getByRole("button", { name: "Try again now" })).toBeInTheDocument();
  });

  it("tells a person who has not signed in with ChatGPT that research is off for them", async () => {
    stubApi(report({ state: "paused", paused: "sign_in", signIn: true }));
    render(<AddedResearch wineId={12} pollMs={1000} />);
    await waitFor(() => expect(status()).toHaveAttribute("data-research", "paused"));
    expect(status()).toHaveTextContent(
      "Research is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine.",
    );
    expect(status()).not.toHaveTextContent("waiting for someone");
  });

  it("keeps the general words when research has stopped for another reason", async () => {
    stubApi(report({ state: "paused", paused: "usage_limit", signIn: true }));
    render(<AddedResearch wineId={12} pollMs={1000} />);
    await waitFor(() => expect(status()).toHaveAttribute("data-research", "paused"));
    expect(status()).toHaveTextContent("The AI plan has reached its limit for now.");
  });

  it("keeps asking through a dropped connection", async () => {
    stubApi("fails", "fails", done);
    const { container } = render(<AddedResearch wineId={12} pollMs={5} />);
    expect(container).toBeEmptyDOMElement();
    expect(await screen.findByText("At its best around 2030")).toBeInTheDocument();
  });
});

describe("research on the wine page", () => {
  it("shows nothing for a wine with research and nothing waiting", () => {
    const calls = stubApi(done);
    const { container } = render(<WineResearchNote wineId={12} report={done} pollMs={5} />);
    expect(container).toBeEmptyDOMElement();
    expect(calls).toHaveLength(0);
  });

  it("says it is researching, and reads the page again when the research lands", async () => {
    stubApi(running, done);
    render(<WineResearchNote wineId={12} report={queued} pollMs={5} />);
    expect(status()).toHaveTextContent("Researching…");

    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says when it failed, and Try again puts the wine back in line", async () => {
    const calls = stubApi(running);
    render(<WineResearchNote wineId={12} report={failed} pollMs={1000} />);
    expect(status()).toHaveTextContent("The research did not work.");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(status()).toHaveTextContent("Researching… about a minute"));
    expect(calls).toEqual([{ url: "/api/wines/12/research", method: "POST" }]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("says so when asking again does not go through", async () => {
    stubApi("fails");
    render(<WineResearchNote wineId={12} report={failed} pollMs={1000} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("That did not go through. Try again.")).toBeInTheDocument();
    expect(status()).toHaveTextContent("The research did not work.");
  });
});
