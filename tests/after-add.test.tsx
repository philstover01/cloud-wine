import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { Cellar } from "@/components/Cellar";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { ManualAdd } from "@/components/ManualAdd";
import type { CellarWine } from "@/lib/cellar/list";
import type { ResearchEntry, ResearchReport } from "@/lib/research/report";

// Every wine and research answer here is invented for these tests.
const PHOTO = "2026/3f0c1a52-8f6d-4c0e-9a55-2f7f4f1f0a11.jpg";
const LABEL = {
  producer: "Halden Brook",
  name: "Estate Red",
  vintage: 2020,
  appellation: null,
  region: null,
  country: null,
  grapes: [],
  colour: "red",
  style: null,
};

const found: ResearchEntry = {
  id: 1,
  readyFrom: 2024,
  peak: 2030,
  drinkBy: 2036,
  rung: 3,
  confidence: "low",
  reason: "Going by the grape and the place.",
  sources: [],
  createdAt: "2026-12-03T18:00:00.000Z",
};
const report = (changes: Partial<ResearchReport>): ResearchReport => ({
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
const running = report({ state: "running", researching: true });
const done = report({ state: "done", status: "ready", window: { readyFrom: 2024, peak: 2030, drinkBy: 2036 }, research: found, history: [found] });

type Call = { url: string; method: string };

/** Answers by address; a list of replies is given one at a time and the last repeats. */
function stubApi(answers: Record<string, unknown | unknown[]>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET" });
      const answer = answers[url];
      if (answer === undefined) throw new Error(`Unexpected request to ${url}`);
      const body = Array.isArray(answer) ? (answer.length > 1 ? answer.shift() : answer[0]) : answer;
      return { ok: true, status: 200, json: async () => body };
    }),
  );
  return calls;
}

afterEach(() => {
  for (const mock of Object.values(router)) mock.mockReset();
  vi.unstubAllGlobals();
});

describe("after a bottle is added from a photo", () => {
  it("offers the wine's page beside adding another, and shows the research as it lands", async () => {
    stubApi({
      "/api/labels/read": { details: LABEL },
      "/api/bottles": { wineId: 12, bottleId: 30, matched: false, bottlesInCellar: 1 },
      "/api/wines/12/research": [running, running, done],
    });
    render(<ConfirmBottle photoId={PHOTO} researchPollMs={40} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to the cellar" }));
    expect(await screen.findByRole("heading", { name: "Added to the cellar" })).toBeInTheDocument();

    const see = screen.getByRole("link", { name: "See it in the cellar" });
    const another = screen.getByRole("link", { name: "Add another bottle" });
    expect(see).toHaveAttribute("href", "/wines/12");
    expect(another).toHaveAttribute("href", "/add");
    // Side by side, both thumb-sized; adding another stays the main one.
    expect(see.parentElement).toBe(another.parentElement);
    expect(see.className).toContain("min-h-14");
    expect(another.className).toContain("bg-burgundy");
    expect(see.className).not.toContain("bg-burgundy");

    const card = await screen.findByRole("region", { name: "Drinking window" });
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Researching… about a minute"));

    // The research completes: the screen updates by itself.
    expect(await within(card).findByText("At its best around 2030")).toBeInTheDocument();
    expect(within(card).getByText(/Confidence: Low/)).toHaveTextContent("●○○");
    expect(within(card).getByText("Going by the grape and the place.")).toBeInTheDocument();
    expect(within(card).queryByRole("status")).toBeNull();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("after a bottle is added by hand", () => {
  it("offers the wine's page and shows the research", async () => {
    stubApi({
      "/api/wines": { wineId: 8, matched: false, added: 1, bottlesInCellar: 1 },
      "/api/wines/8/research": [running, done],
    });
    render(<ManualAdd researchPollMs={20} />);
    fireEvent.change(screen.getByLabelText("Producer"), { target: { value: "Halden Brook" } });
    fireEvent.change(screen.getByLabelText("Wine"), { target: { value: "Estate Red" } });
    fireEvent.change(screen.getByLabelText("Vintage"), { target: { value: "2020" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));

    expect(await screen.findByRole("link", { name: "See it in the cellar" })).toHaveAttribute("href", "/wines/8");
    expect(screen.getByRole("button", { name: "Add another by hand" })).toBeInTheDocument();
    expect(await screen.findByText("At its best around 2030")).toBeInTheDocument();
  });
});

let nextId = 1;
const wine = (changes: Partial<CellarWine>): CellarWine => ({
  id: nextId++,
  producer: "Halden Brook",
  name: "Estate Red",
  vintage: 2020,
  appellation: null,
  region: null,
  country: null,
  grapes: [],
  colour: "red",
  bottles: 1,
  status: null,
  window: { readyFrom: null, peak: null, drinkBy: null },
  own: { readyFrom: false, peak: false, drinkBy: false },
  confidence: null,
  photo: null,
  research: "none",
  ...changes,
});
const READY = { status: "ready", window: { readyFrom: 2024, peak: 2030, drinkBy: 2036 }, confidence: "medium", research: "done" } as const;
const row = (producer: string) => screen.getByText(producer).closest("li")!;

describe("research on a cellar row", () => {
  it("says Researching… while a wine's research is queued or running, in place of having no window", () => {
    stubApi({});
    render(
      <Cellar
        year={2026}
        wines={[
          wine({ producer: "Queued Quarter", research: "queued" }),
          wine({ producer: "Running Ridge", research: "running" }),
          wine({ producer: "Paused Paddock", research: "paused" }),
          wine({ producer: "Fresh Look", ...READY, research: "running" }),
          wine({ producer: "Settled Slope", ...READY }),
          wine({ producer: "Never Asked" }),
        ]}
      />,
    );

    for (const producer of ["Queued Quarter", "Running Ridge"]) {
      expect(within(row(producer)).getByText("Researching…")).toBeInTheDocument();
      expect(within(row(producer)).queryByText("No window yet")).toBeNull();
    }
    expect(within(row("Paused Paddock")).getByText("Research paused")).toBeInTheDocument();
    // A wine being researched again keeps its status while it waits.
    expect(within(row("Fresh Look")).getByText("Ready")).toBeInTheDocument();
    expect(within(row("Fresh Look")).getByText("Researching…")).toBeInTheDocument();
    expect(within(row("Settled Slope")).queryByText("Researching…")).toBeNull();
    expect(within(row("Never Asked")).getByText("No window yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says plainly when the research failed, and Try again asks for it again", async () => {
    const calls = stubApi({ "/api/wines/41/research": running });
    render(<Cellar year={2026} wines={[wine({ id: 41, producer: "Stony Rise", research: "failed" }), wine({ producer: "Settled Slope", ...READY })]} />);

    const failed = row("Stony Rise");
    expect(within(failed).getByRole("status")).toHaveTextContent("The research did not work.");
    const again = within(failed).getByRole("button", { name: "Try again" });
    expect(again.className).toContain("min-h-11");
    // Not inside the link that opens the wine.
    expect(again.closest("a")).toBeNull();
    expect(within(row("Settled Slope")).queryByRole("button")).toBeNull();

    fireEvent.click(again);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(calls).toEqual([{ url: "/api/wines/41/research", method: "POST" }]);
  });

  it("reads the list again each time a wine is finished, and not otherwise", async () => {
    const progress = (researched: number, waiting: number) => ({ total: 2, researched, failed: 0, waiting, paused: null });
    const calls = stubApi({ "/api/research": [progress(0, 2), progress(0, 2), progress(1, 1), progress(1, 1)] });
    render(<Cellar year={2026} pollMs={10} wines={[wine({ research: "running" }), wine({ research: "queued" })]} />);

    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when no wine is waiting for research", async () => {
    const calls = stubApi({});
    render(<Cellar year={2026} pollMs={5} wines={[wine({ ...READY }), wine({ research: "failed" })]} />);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(calls).toHaveLength(0);
  });
});
