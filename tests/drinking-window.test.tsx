import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrinkingWindow } from "@/components/DrinkingWindow";
import type { ResearchEntry, ResearchReport } from "@/lib/research/report";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

// Original sample data; not a real wine or a real source.
const looked: ResearchEntry = {
  id: 7,
  readyFrom: 2027,
  peak: 2030,
  drinkBy: 2034,
  rung: 2,
  confidence: "medium",
  reason: "Other vintages of this wine have kept about twelve years.",
  sources: [],
  createdAt: "2026-12-01T18:00:00.000Z",
};

const report = (changes: Partial<ResearchReport> = {}): ResearchReport => ({
  status: "hold",
  researching: false,
  state: "done",
  paused: null,
  window: { readyFrom: 2027, peak: 2030, drinkBy: 2034 },
  own: { readyFrom: false, peak: false, drinkBy: false },
  research: looked,
  history: [looked],
  ...changes,
});
const withOwnDrinkBy = report({ window: { readyFrom: 2027, peak: 2030, drinkBy: 2040 }, own: { readyFrom: false, peak: false, drinkBy: true } });
const unresearched = report({ status: null, research: null, history: [], window: { readyFrom: null, peak: null, drinkBy: null } });

type Reply = { ok?: boolean; status?: number; body: unknown };
type Call = { url: string; method: string; body: unknown };

/** Answers each request with the next reply in line. */
function stubApi(...replies: Reply[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const reply = replies.shift();
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      const ok = reply.ok ?? true;
      return { ok, status: reply.status ?? (ok ? 200 : 500), json: async () => reply.body };
    }),
  );
  return calls;
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save dates" }));
const status = () => screen.getByRole("status");
const show = (initial = report(), pollMs = 5) =>
  render(<DrinkingWindow wineId={12} wineName="Larkspur Hill Syrah 2022" report={initial} pollMs={pollMs} />);

afterEach(() => {
  vi.unstubAllGlobals();
  router.push.mockClear();
});

const backLinks = () => screen.queryAllByRole("link", { name: "Back to the wine" });

describe("drinking window", () => {
  it("shows the window, the status as a word, the confidence as a word, and the reason", () => {
    show();
    expect(screen.getByRole("heading", { name: "Drinking window" })).toBeInTheDocument();
    expect(screen.getByText("Larkspur Hill Syrah 2022")).toBeInTheDocument();
    expect(field("Ready from")).toHaveValue("2027");
    expect(field("At its best")).toHaveValue("2030");
    expect(field("Drink by")).toHaveValue("2034");
    expect(screen.getByText("Hold")).toBeInTheDocument();
    expect(screen.getByText(/Confidence: Medium/)).toBeInTheDocument();
    expect(screen.getByText(looked.reason)).toBeInTheDocument();
    expect(field("Drink by")).toHaveAccessibleDescription("From the research. Change it to set your own.");
    expect(screen.queryByRole("button", { name: /go back to the research/ })).not.toBeInTheDocument();
  });

  it("marks a date set by hand as your own and says what the research found", () => {
    show(withOwnDrinkBy);
    expect(field("Drink by")).toHaveValue("2040");
    expect(field("Drink by")).toHaveAccessibleDescription("Your own date. The research says 2034.");
    expect(field("At its best")).toHaveAccessibleDescription("From the research. Change it to set your own.");
    expect(screen.getByText("by your dates")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /go back to the research/ })).toHaveLength(1);
  });

  it("saves only the dates that were changed", async () => {
    const calls = stubApi({ body: withOwnDrinkBy });
    show();
    type("Drink by", "2040");
    save();

    await waitFor(() => expect(status()).toHaveTextContent("Saved."));
    expect(calls).toEqual([{ url: "/api/wines/12/research/override", method: "PUT", body: { drinkBy: 2040 } }]);
    expect(field("Drink by")).toHaveAccessibleDescription("Your own date. The research says 2034.");
    expect(router.push).toHaveBeenCalledWith("/wines/12#drinking-window");
  });

  it("emptying your own date goes back to the research", async () => {
    const calls = stubApi({ body: report() });
    show(withOwnDrinkBy);
    type("Drink by", "");
    save();

    await waitFor(() => expect(status()).toHaveTextContent("Saved."));
    expect(calls[0].body).toEqual({ drinkBy: null });
    expect(field("Drink by")).toHaveValue("2034");
  });

  it("one tap goes back to the research for one date", async () => {
    const calls = stubApi({ body: report() });
    show(withOwnDrinkBy);
    fireEvent.click(screen.getByRole("button", { name: "Drink by: go back to the research" }));

    await waitFor(() => expect(status()).toHaveTextContent("Drink by is back to the research."));
    expect(calls).toEqual([{ url: "/api/wines/12/research/override", method: "PUT", body: { drinkBy: null } }]);
    expect(field("Drink by")).toHaveValue("2034");
    expect(screen.queryByRole("button", { name: /go back to the research/ })).not.toBeInTheDocument();
  });

  it("names a date that is not a year and sends nothing", () => {
    const calls = stubApi();
    show();
    type("Drink by", "soon");
    save();

    expect(field("Drink by")).toBeInvalid();
    expect(field("Drink by")).toHaveAccessibleDescription(/Give a year, like 2031\./);
    expect(status()).toHaveTextContent("Some dates need another look.");
    expect(calls).toEqual([]);
  });

  it("sends nothing when nothing changed, and puts an emptied researched date back", () => {
    const calls = stubApi();
    show();
    type("At its best", "");
    save();

    expect(status()).toHaveTextContent("Nothing to change.");
    expect(field("At its best")).toHaveValue("2030");
    expect(calls).toEqual([]);
  });

  it("shows what the server says about a date and keeps what was typed", async () => {
    stubApi({
      ok: false,
      status: 422,
      body: { error: "Some dates need another look.", fields: { drinkBy: "That is before the ready-from year, 2027." } },
    });
    show();
    type("Drink by", "2025");
    save();

    await waitFor(() => expect(status()).toHaveTextContent("Some dates need another look."));
    expect(field("Drink by")).toHaveAccessibleDescription(/That is before the ready-from year, 2027\./);
    expect(field("Drink by")).toHaveValue("2025");
  });

  it("researches again, waits for the result, and keeps your own date", async () => {
    const later: ResearchEntry = { ...looked, id: 8, readyFrom: 2028, peak: 2031, drinkBy: 2036, reason: "A second look." };
    const arrived = report({
      window: { readyFrom: 2028, peak: 2031, drinkBy: 2040 },
      own: { readyFrom: false, peak: false, drinkBy: true },
      research: later,
      history: [later, looked],
    });
    const calls = stubApi(
      { status: 202, body: { ...withOwnDrinkBy, researching: true } },
      { body: { ...withOwnDrinkBy, researching: true } },
      { body: arrived },
    );
    show(withOwnDrinkBy);
    fireEvent.click(screen.getByRole("button", { name: "Research again" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Researching…" })).toBeDisabled());
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        "Ready from moved from 2027 to 2028; at its best moved from 2030 to 2031; drink by moved from 2034 to 2036, but your own date stays.",
      ),
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST /api/wines/12/research",
      "GET /api/wines/12/research",
      "GET /api/wines/12/research",
    ]);
    expect(field("Ready from")).toHaveValue("2028");
    expect(field("Drink by")).toHaveValue("2040");
    expect(field("Drink by")).toHaveAccessibleDescription("Your own date. The research says 2036.");
    expect(screen.getByText("A second look.")).toBeInTheDocument();
    expect(screen.getByText(/Researched 2 times/)).toBeInTheDocument();
  });

  it("a result arriving does not overwrite a date being typed", async () => {
    const later: ResearchEntry = { ...looked, id: 8, drinkBy: 2036 };
    stubApi(
      { status: 202, body: report({ researching: true }) },
      { body: report({ window: { readyFrom: 2027, peak: 2030, drinkBy: 2036 }, research: later, history: [later, looked] }) },
    );
    show(report(), 30);
    fireEvent.click(screen.getByRole("button", { name: "Research again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Researching…" })).toBeInTheDocument());
    type("Drink by", "204");

    await waitFor(() => expect(status()).toHaveTextContent("Drink by moved from 2034 to 2036."));
    expect(field("Drink by")).toHaveValue("204");
    expect(screen.getByRole("button", { name: "Save dates" })).toBeInTheDocument();
  });

  it("says so when the research does not come back", async () => {
    stubApi({ status: 202, body: report({ researching: true }) }, { body: report() });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Research again" }));

    await waitFor(() => expect(status()).toHaveTextContent("The research did not come back. Try again later."));
    expect(screen.getByRole("button", { name: "Research again" })).toBeEnabled();
  });

  it("a wine with no research can be researched, or given dates by hand", async () => {
    const calls = stubApi({
      body: { ...unresearched, status: "ready", window: { readyFrom: null, peak: null, drinkBy: 2030 }, own: { readyFrom: false, peak: false, drinkBy: true } },
    });
    show(unresearched);
    expect(screen.getByText("This wine has not been researched yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Research this wine" })).toBeEnabled();
    expect(field("Drink by")).toHaveAccessibleDescription("Not researched yet. Add your own.");

    type("Drink by", "2030");
    save();
    await waitFor(() => expect(status()).toHaveTextContent("Saved."));
    expect(calls[0].body).toEqual({ drinkBy: 2030 });
    expect(field("Drink by")).toHaveAccessibleDescription("Your own date.");
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("waits for research already under way when the screen opens", async () => {
    const calls = stubApi({ body: report() });
    await act(async () => {
      show({ ...unresearched, researching: true });
    });
    expect(screen.getByText("The research is on its way.")).toBeInTheDocument();

    await waitFor(() => expect(status()).toHaveTextContent("The research is in."));
    expect(calls).toHaveLength(1);
    expect(field("Drink by")).toHaveValue("2034");
  });

  describe("the way out", () => {
    it("is back to the wine while the dates are as they were", () => {
      show();
      expect(screen.queryByRole("button", { name: "Save dates" })).not.toBeInTheDocument();
      expect(backLinks()).toHaveLength(1);
      expect(backLinks()[0]).toHaveAttribute("href", "/wines/12#drinking-window");
    });

    it("becomes Save dates once a date is edited, with back to the wine still there", () => {
      show();
      type("Drink by", "2040");
      expect(screen.getByRole("button", { name: "Save dates" })).toBeEnabled();
      expect(backLinks()).toHaveLength(1);
      expect(backLinks()[0]).toHaveAttribute("href", "/wines/12#drinking-window");

      type("Drink by", "2034");
      expect(screen.queryByRole("button", { name: "Save dates" })).not.toBeInTheDocument();
      expect(backLinks()).toHaveLength(1);
    });

    it("is back to the wine after research lands and fills the fields, and says what changed", async () => {
      const later: ResearchEntry = { ...looked, id: 8, drinkBy: 2035 };
      stubApi(
        { status: 202, body: report({ researching: true }) },
        { body: report({ window: { readyFrom: 2027, peak: 2030, drinkBy: 2035 }, research: later, history: [later, looked] }) },
      );
      show();
      fireEvent.click(screen.getByRole("button", { name: "Research again" }));

      await waitFor(() => expect(status()).toHaveTextContent("Drink by moved from 2034 to 2035."));
      expect(field("Drink by")).toHaveValue("2035");
      expect(screen.queryByRole("button", { name: "Save dates" })).not.toBeInTheDocument();
      expect(backLinks()).toHaveLength(1);
      expect(router.push).not.toHaveBeenCalled();
    });

    it("says so when the research kept the same dates", async () => {
      const later: ResearchEntry = { ...looked, id: 8, reason: "Looked again." };
      stubApi({ status: 202, body: report({ researching: true }) }, { body: report({ research: later, history: [later, looked] }) });
      show();
      fireEvent.click(screen.getByRole("button", { name: "Research again" }));

      await waitFor(() => expect(status()).toHaveTextContent("The research is in. The dates did not change."));
    });
  });
});
