import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import HomePage from "@/app/page";
import WhatToOpenPage from "@/app/open/page";
import { MORE_LINKS } from "@/components/SiteNav";
import { WhatToOpen } from "@/components/WhatToOpen";
import type { CellarWine } from "@/lib/cellar/list";
import { addBottle, closeDb, createWine, getDb } from "@/lib/db";
import type { Suggestion } from "@/lib/sommelier/suggest";

type Reply = { ok: boolean; status?: number; body: unknown };

function stubApi(reply?: Reply | (() => Promise<Reply>)) {
  const calls: { url: string; method?: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      const answer = typeof reply === "function" ? await reply() : reply;
      return { ok: answer.ok, status: answer.status ?? (answer.ok ? 200 : 500), json: async () => answer.body };
    }),
  );
  return calls;
}

/** Original sample data. */
function wine(changes: Partial<CellarWine>): CellarWine {
  return {
    id: 1,
    producer: "Halden Brook",
    name: "Estate Red",
    vintage: 2020,
    appellation: null,
    region: null,
    country: null,
    grapes: [],
    colour: "red",
    bottles: 1,
    status: "ready",
    window: { readyFrom: 2024, peak: 2028, drinkBy: 2034 },
    own: { readyFrom: false, peak: false, drinkBy: false },
    confidence: "medium",
    photo: null,
    research: "done",
    ...changes,
  };
}

const PICKS: Suggestion[] = [
  { bottleId: 11, reason: "At its peak, and a red suits the food.", wine: wine({ id: 103, producer: "Poggio Sereno", name: "Riserva", vintage: 2016, status: "peak", bottles: 3 }) },
  { bottleId: 12, reason: "Should be opened soon.", wine: wine({ id: 106, producer: "Cave Lumière", name: "Brut", vintage: null, status: "drink_up", colour: "white" }) },
];

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: /^Suggest/ }));

/** Renders a page that reads the database, over a throwaway DATA_DIR with `bottles` bottles of one wine. */
async function renderPage(page: () => React.ReactNode | Promise<React.ReactNode>, bottles: number) {
  const previous = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-open-"));
  process.env.DATA_DIR = dataDir;
  try {
    const db = getDb();
    if (bottles > 0) {
      const added = createWine(db, { producer: "Halden Brook", name: "Estate Red", vintage: 2020 });
      for (let i = 0; i < bottles; i++) addBottle(db, { wineId: added.id });
    }
    return render(await page());
  } finally {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what should we open?", () => {
  it("is under More in the bar at the top, not a button on the cellar home", async () => {
    stubApi({ ok: true, body: {} });
    await renderPage(() => HomePage({}), 1);
    expect(screen.queryByRole("link", { name: "What should we open?" })).toBeNull();
    expect(MORE_LINKS).toContainEqual({ href: "/open", label: "What should we open?" });
  });

  it("says so when the cellar is empty, with no form", async () => {
    await renderPage(() => WhatToOpenPage(), 0);
    expect(screen.getByRole("heading", { level: 1, name: "What should we open?" })).toBeInTheDocument();
    expect(screen.getByText(/nothing in the cellar to choose from yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the start" })).toHaveAttribute("href", "/");
  });

  it("shows the form when there is a bottle, with one heading and no script type", async () => {
    await renderPage(() => WhatToOpenPage(), 1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(document.querySelector(".font-display")).toBeNull();
    expect(field("What is the occasion?")).toHaveValue("");
    expect(field("How many people?")).toHaveValue("");
    // CW-75: a plain word, not "1 to 99, if you like".
    expect(field("How many people?")).toHaveAttribute("placeholder", "Optional");
    expect(field("What are you eating?")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Suggest bottles" }).className).toContain("min-h-14");
  });

  it("asks for the occasion and sends nothing without it", () => {
    const calls = stubApi();
    render(<WhatToOpen />);
    type("How many people?", "lots");
    submit();
    expect(calls).toEqual([]);
    expect(screen.getByText("Say what the occasion is.")).toBeInTheDocument();
    expect(screen.getByText("A whole number from 1 to 99, or leave it empty.")).toBeInTheDocument();
    expect(field("What is the occasion?")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Some details need another look.");
  });

  it("sends the occasion and shows each pick with its status in words, its reason and a way to the wine", async () => {
    const calls = stubApi({ ok: true, body: { picks: PICKS } });
    render(<WhatToOpen />);
    type("What is the occasion?", "Sunday lunch");
    type("How many people?", "6");
    type("What are you eating?", "Roast lamb");
    submit();

    const list = await screen.findByRole("region", { name: "Open one of these" });
    expect(calls).toEqual([
      { url: "/api/recommend", method: "POST", body: { description: "Sunday lunch", guests: 6, menu: "Roast lamb" } },
    ]);
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Poggio Sereno");
    expect(rows[0]).toHaveTextContent("Riserva 2016");
    expect(rows[0]).toHaveTextContent("3 bottles");
    expect(rows[0]).toHaveTextContent("Peak");
    expect(rows[0]).toHaveTextContent("At its peak, and a red suits the food.");
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/wines/103");
    expect(rows[1]).toHaveTextContent("Brut NV");
    expect(rows[1]).toHaveTextContent("1 bottle");
    expect(rows[1]).toHaveTextContent("Drink up");
    expect(screen.getByRole("button", { name: "Suggest again" })).toBeEnabled();
  });

  it("leaves out what was not typed", async () => {
    const calls = stubApi({ ok: true, body: { picks: [PICKS[0]] } });
    render(<WhatToOpen />);
    type("What is the occasion?", "  A quiet Tuesday ");
    submit();
    await screen.findByRole("region", { name: "Open this" });
    expect(calls[0].body).toEqual({ description: "A quiet Tuesday" });
  });

  it("says it is looking, and does not ask twice meanwhile", async () => {
    let finish: (reply: Reply) => void = () => {};
    const calls = stubApi(() => new Promise<Reply>((resolve) => (finish = resolve)));
    render(<WhatToOpen />);
    type("What is the occasion?", "Dinner");
    submit();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Looking through the cellar…"));
    expect(screen.getByRole("button", { name: "Suggest bottles" })).toBeDisabled();
    finish({ ok: true, body: { picks: [] } });
    await screen.findByRole("region", { name: "Nothing stands out" });
    expect(screen.getByText(/Nothing in the cellar suits this just now/)).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it("shows the server's words when it cannot help, and keeps what was typed", async () => {
    stubApi({ ok: false, status: 429, body: { error: "Suggestions are busy right now. Try again in a minute." } });
    render(<WhatToOpen />);
    type("What is the occasion?", "Dinner");
    submit();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Suggestions are busy right now. Try again in a minute."),
    );
    expect(field("What is the occasion?")).toHaveValue("Dinner");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("has a plain line for a request that never arrives", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError(""))));
    render(<WhatToOpen />);
    type("What is the occasion?", "Dinner");
    submit();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("We could not come up with suggestions. Try again."),
    );
  });
});
