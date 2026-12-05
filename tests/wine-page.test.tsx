import { placeLadder } from "@/lib/origins/ladder";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// The page asks whose device is looking; in these tests nobody's cookie is sent.
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import WinePageRoute from "@/app/wines/[id]/page";
import { RUNG_LINES, WinePage } from "@/components/WinePage";
import { STUB_FIXTURES, type StubFixture } from "@/lib/ai/stub/fixtures";
import { addBottle, addResearch, closeDb, createWine, getDb } from "@/lib/db";
import type { ResearchEntry, ResearchReport } from "@/lib/research/report";
import { drinkStatus } from "@/lib/research/status";
import type { WinePageBottle, WinePageData } from "@/lib/wines/page";

const TODAY = new Date(2026, 11, 2);

const NO_REPORT: ResearchReport = {
  status: null,
  researching: false,
  state: "none",
  paused: null,
  window: { readyFrom: null, peak: null, drinkBy: null },
  own: { readyFrom: false, peak: false, drinkBy: false },
  research: null,
  history: [],
};

function entryOf(fixture: StubFixture): ResearchEntry {
  const { readyFrom, peak, drinkBy, rung, confidence, reason, sources } = fixture.research;
  return { id: 1, readyFrom, peak, drinkBy, rung, confidence, reason, sources: [...sources], createdAt: "2026-12-01T12:00:00.000Z" };
}

/** A wine from the stub provider's fixtures, as the page would get it once researched. */
function fromFixture(fixture: StubFixture, changes: Partial<WinePageData> = {}): WinePageData {
  const research = entryOf(fixture);
  const window = { readyFrom: research.readyFrom, peak: research.peak, drinkBy: research.drinkBy };
  return {
    id: 12,
    ...fixture.label,
    subRegion: fixture.label.subRegion ?? null,
    vineyard: fixture.label.vineyard ?? null,
    ladder: placeLadder(fixture.label),
    grapes: [...fixture.label.grapes],
    fromResearch: [],
    photo: null,
    report: { ...NO_REPORT, status: drinkStatus(window, TODAY), window, research, history: [research] },
    bottles: [bottle({ id: 1 })],
    events: [],
    ...changes,
  };
}

const bottle = (changes: Partial<WinePageBottle> = {}): WinePageBottle => ({
  id: 1,
  inCellar: true,
  addedAt: "2026-11-01T12:00:00.000Z",
  consumedAt: null,
  drunkOn: null,
  rating: null,
  note: null,
  event: null,
  ...changes,
});

const firstOnRung = (rung: number) => STUB_FIXTURES.find((fixture) => fixture.research.rung === rung)!;
const show = (wine: WinePageData) => render(<WinePage wine={wine} today={TODAY} />);
const windowCard = () => screen.getByRole("region", { name: "Drinking window" });

describe("wine page", () => {
  it.each([1, 2, 3, 4])("shows a wine researched on rung %i", (rung) => {
    const fixture = firstOnRung(rung);
    const { research, label } = fixture;
    show(fromFixture(fixture));

    expect(screen.getByRole("heading", { level: 1, name: label.producer })).toBeInTheDocument();
    expect(screen.getByText(`${label.name} ${label.vintage ?? "NV"}`)).toBeInTheDocument();

    const card = windowCard();
    // The drinking window screen comes back here, to this card.
    expect(card).toHaveAttribute("id", "drinking-window");
    const words = { high: "High", medium: "Medium", low: "Low" }[research.confidence];
    const dots = { high: "●●●", medium: "●●○", low: "●○○" }[research.confidence];
    expect(within(card).getByText(new RegExp(`Confidence: ${words}`))).toHaveTextContent(dots);
    expect(within(card).getByText(research.reason)).toBeInTheDocument();
    expect(within(card).getByText(RUNG_LINES[rung])).toBeInTheDocument();
    expect(card.querySelector("[data-status]")).not.toBeNull();

    // The three dates, and a timeline with today marked.
    for (const year of [research.readyFrom, research.peak, research.drinkBy]) {
      expect(within(card).getAllByText(String(year)).length).toBeGreaterThan(0);
    }
    const timeline = within(card).getByRole("img");
    expect(timeline).toHaveAccessibleName(new RegExp(`drink by ${research.drinkBy}\\. Today is in 2026\\.$`));
    expect(timeline.querySelector('[data-part="today"]')).toHaveTextContent("Today");
    expect(timeline.querySelector('[data-part="window"]')).not.toBeNull();
    expect(timeline.querySelector('[data-part="peak"]')).not.toBeNull();

    const links = within(card).queryAllByRole("link").filter((link) => link.getAttribute("target") === "_blank");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      research.sources.map((source) => [source.title, source.url]),
    );
    if (research.sources.length === 0) expect(within(card).getByText("No sources to show for this one.")).toBeInTheDocument();
  });

  it("has every rung among the fixtures it is tested with", () => {
    expect([1, 2, 3, 4].map((rung) => firstOnRung(rung)?.research.rung)).toEqual([1, 2, 3, 4]);
  });

  it("shows the status as a word and the one date that matters", () => {
    // Ready 2026, best 2030, drink by 2036: at the end of 2026 it is Ready.
    show(fromFixture(firstOnRung(1)));
    expect(within(windowCard()).getByText("Ready")).toBeInTheDocument();
    expect(within(windowCard()).getByText("At its best around 2030")).toBeInTheDocument();
  });

  it("handles a wine with no research yet", () => {
    const { label } = firstOnRung(1);
    show({ ...fromFixture(firstOnRung(1)), ...label, report: NO_REPORT });
    const card = windowCard();
    expect(within(card).getByText("No window yet")).toBeInTheDocument();
    expect(within(card).getByText(/has not been researched yet/)).toBeInTheDocument();
    expect(within(card).queryByRole("img")).toBeNull();
    expect(within(card).queryByText(/Confidence/)).toBeNull();
    expect(within(card).getByRole("link", { name: "Research this wine or set dates" })).toHaveAttribute("href", "/wines/12/window");
  });

  it("says it is researching while the wine is waiting for it or being researched", () => {
    const { unmount } = show(fromFixture(firstOnRung(1), { report: { ...NO_REPORT, researching: true, state: "running" } }));
    expect(within(windowCard()).getByRole("status")).toHaveTextContent("Researching… about a minute");
    expect(within(windowCard()).queryByText(/has not been researched yet/)).toBeNull();
    unmount();

    show(fromFixture(firstOnRung(1), { report: { ...NO_REPORT, researching: true, state: "queued" } }));
    expect(within(windowCard()).getByRole("status")).toHaveTextContent("Researching… other wines are ahead of this one");
  });

  it("says plainly when the research failed, with a way to try again", () => {
    show(fromFixture(firstOnRung(1), { report: { ...NO_REPORT, state: "failed" } }));
    expect(within(windowCard()).getByRole("status")).toHaveTextContent("The research did not work.");
    expect(within(windowCard()).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(within(windowCard()).queryByText(/has not been researched yet/)).toBeNull();
  });

  it("marks a person's own dates, with or without research", () => {
    const researched = fromFixture(firstOnRung(1));
    const { unmount } = show({
      ...researched,
      report: { ...researched.report, window: { readyFrom: 2026, peak: 2030, drinkBy: 2040 }, own: { readyFrom: false, peak: false, drinkBy: true } },
    });
    expect(within(windowCard()).getByText("2040")).toBeInTheDocument();
    expect(within(windowCard()).getAllByText("your date")).toHaveLength(1);
    unmount();

    show({
      ...researched,
      report: { ...NO_REPORT, status: "hold", window: { readyFrom: 2030, peak: null, drinkBy: null }, own: { readyFrom: true, peak: false, drinkBy: false } },
    });
    const card = windowCard();
    expect(within(card).getByRole("img")).toHaveAccessibleName("Ready from 2030. Today is in 2026.");
    expect(within(card).getAllByText("Not known")).toHaveLength(2);
    expect(within(card).getByText(/These are your own dates/)).toBeInTheDocument();
  });

  it("only links sources that are ordinary web addresses", () => {
    const researched = fromFixture(firstOnRung(1));
    const research: ResearchEntry = {
      ...researched.report.research!,
      sources: [
        { title: "Sample page", url: "https://example.com/cloud-wine-test/a" },
        { title: "Not a web page", url: "javascript:alert(1)" },
        { title: "", url: "https://example.com/cloud-wine-test/b" },
        { title: "No address", url: "" },
      ],
    };
    show({ ...researched, report: { ...researched.report, research } });
    const links = within(windowCard()).getAllByRole("link").filter((link) => link.getAttribute("target") === "_blank");
    expect(links.map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("rel")])).toEqual([
      ["Sample page", "https://example.com/cloud-wine-test/a", "noopener noreferrer"],
      ["example.com", "https://example.com/cloud-wine-test/b", "noopener noreferrer"],
    ]);
    expect(within(windowCard()).getByText("Not a web page")).toBeInTheDocument();
    expect(within(windowCard()).getByText("No address")).toBeInTheDocument();
  });

  it("shows the label photo when there is one", () => {
    const { unmount } = show(fromFixture(firstOnRung(2), { photo: "/api/photos/2026/abcd.jpg" }));
    expect(screen.getByRole("img", { name: "The label" })).toHaveAttribute("src", "/api/photos/2026/abcd.jpg");
    unmount();
    show(fromFixture(firstOnRung(2)));
    expect(screen.queryByRole("img", { name: "The label" })).toBeNull();
  });

  it("shows where the wine is from and what it is, leaving out what is not known", () => {
    const { unmount } = show(fromFixture(firstOnRung(1)));
    expect(screen.getByText("Gevrey-Chambertin · Burgundy · France")).toBeInTheDocument();
    expect(screen.getByText("Pinot Noir · Red · still")).toBeInTheDocument();
    unmount();
    // Non-vintage, no appellation or region, no grapes.
    show(fromFixture(STUB_FIXTURES.find((fixture) => fixture.id === "villa-serena-sparkling-nv")!));
    expect(screen.getByText("Spumante Bianco NV")).toBeInTheDocument();
    expect(screen.getByText("Italy")).toBeInTheDocument();
    expect(screen.getByText("White · sparkling")).toBeInTheDocument();
  });

  it("lists the bottles in the cellar and the ones drunk, with ratings", () => {
    show(
      fromFixture(firstOnRung(1), {
        bottles: [
          bottle({ id: 1 }),
          bottle({ id: 2 }),
          bottle({ id: 3, addedAt: "2026-11-15T12:00:00.000Z" }),
          bottle({ id: 4, inCellar: false, consumedAt: "2026-11-20T12:00:00.000Z", drunkOn: "2026-11-20", rating: 4, note: "Lovely with the stew." }),
        ],
      }),
    );
    const card = screen.getByRole("region", { name: "Bottles" });
    expect(card).toHaveTextContent("3 bottles in the cellar. 1 bottle opened.");
    const inCellar = within(within(card).getByRole("list", { name: "In the cellar" })).getAllByRole("listitem");
    expect(inCellar.map((item) => item.textContent)).toEqual(["2 added November 1, 2026", "1 added November 15, 2026"]);
    const drunk = within(within(card).getByRole("list", { name: "Opened" })).getAllByRole("listitem");
    expect(drunk).toHaveLength(1);
    expect(drunk[0]).toHaveTextContent("Opened November 20, 2026");
    expect(drunk[0]).toHaveTextContent("4 out of 5");

    const notes = screen.getByRole("region", { name: "Notes" });
    expect(within(notes).getByText("Lovely with the stew.")).toBeInTheDocument();
    expect(notes).toHaveTextContent("November 20, 2026");
  });

  it("says so when there are no bottles in the cellar and no notes", () => {
    show(fromFixture(firstOnRung(1), { bottles: [] }));
    expect(screen.getByRole("region", { name: "Bottles" })).toHaveTextContent("None in the cellar now.");
    expect(screen.getByRole("region", { name: "Notes" })).toHaveTextContent("No notes yet.");
  });

  it("leaves the way back to the top bar and leads on to the screens that change the wine", () => {
    show(fromFixture(firstOnRung(1)));
    expect(screen.queryByRole("link", { name: "Back to the cellar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Change this wine" })).toHaveAttribute("href", "/wines/12/edit");
    expect(screen.getByRole("link", { name: "Change the dates or research again" })).toHaveAttribute("href", "/wines/12/window");
  });
});

describe("/wines/:id", () => {
  /** Runs with a throwaway DATA_DIR; the database is closed and removed afterwards. */
  async function withCellar(run: () => Promise<void>) {
    const previous = process.env.DATA_DIR;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-page-"));
    process.env.DATA_DIR = dataDir;
    try {
      await run();
    } finally {
      closeDb();
      if (previous === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = previous;
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
  const open = async (id: string) => render(await WinePageRoute({ params: Promise.resolve({ id }) }));

  it("shows a stored wine with its research and bottles", () =>
    withCellar(async () => {
      const db = getDb();
      const { label, research } = firstOnRung(3);
      const wine = createWine(db, { ...label, grapes: [...label.grapes] });
      addBottle(db, { wineId: wine.id });
      addResearch(db, {
        wineId: wine.id,
        readyFrom: research.readyFrom,
        peak: research.peak,
        drinkBy: research.drinkBy,
        rung: research.rung,
        confidence: research.confidence,
        reason: research.reason,
        sources: [...research.sources],
      });
      await open(String(wine.id));
      expect(screen.getByRole("heading", { level: 1, name: label.producer })).toBeInTheDocument();
      expect(screen.getByText(research.reason)).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Bottles" })).toHaveTextContent("1 bottle in the cellar.");
      expect(screen.getByRole("button", { name: "Opened a bottle" })).toBeEnabled();
    }));

  it("shows a stored wine that has not been researched", () =>
    withCellar(async () => {
      const wine = createWine(getDb(), { producer: "Old Ferry Road", name: "Red Blend", vintage: 2022 });
      await open(String(wine.id));
      expect(screen.getByText("No window yet")).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Bottles" })).toHaveTextContent("None in the cellar now.");
    }));

  it.each(["99", "abc", "0", "1e3"])("says so when the wine is not on the list (%s)", (id) =>
    withCellar(async () => {
      await open(id);
      expect(screen.getByRole("heading", { name: "That wine is not on the list" })).toBeInTheDocument();
    }));
});

describe("wine page: events", () => {
  it("lists the events the wine was opened at, each opening its own screen, and names the event on its bottle", () => {
    show(
      fromFixture(firstOnRung(1), {
        bottles: [bottle({ id: 2, inCellar: false, consumedAt: "2026-11-29T12:00:00.000Z", drunkOn: "2026-11-29", event: { id: 3, name: "Sunday dinner" } })],
        events: [
          { id: 4, name: "Birthday", day: "December 1, 2026", bottles: 2 },
          { id: 3, name: "Sunday dinner", day: "November 29, 2026", bottles: 1 },
        ],
      }),
    );
    const card = screen.getByRole("region", { name: "Events" });
    const links = within(card).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/events/4", "/events/3"]);
    expect(links[0]).toHaveTextContent("Birthday");
    expect(links[0]).toHaveTextContent("December 1, 2026 · 2 bottles");
    expect(links[1]).toHaveTextContent("November 29, 2026");
    expect(links[1]).not.toHaveTextContent("bottles");
    expect(within(screen.getByRole("list", { name: "Opened" })).getByText("at Sunday dinner")).toBeInTheDocument();
  });

  it("leaves the card out for a wine never opened at an event", () => {
    show(fromFixture(firstOnRung(1)));
    expect(screen.queryByRole("region", { name: "Events" })).not.toBeInTheDocument();
  });
});

describe("where it comes from", () => {
  const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;

  it("shows the place as a ladder from the country down, with a line about the most specific place", () => {
    show(fromFixture(fixture("tidewater-pinot-2021")));
    const card = screen.getByRole("region", { name: "Where it comes from" });
    expect(within(card).getByTestId("place-ladder")).toHaveTextContent(
      "United States › California › Central Coast › Santa Barbara County › Santa Ynez Valley › Sta. Rita Hills",
    );
    expect(within(card).getByRole("heading", { name: "About Sta. Rita Hills" })).toBeInTheDocument();
    expect(within(card).getByTestId("place-about")).toHaveTextContent(/cool western end of the Santa Ynez Valley/);
    expect(within(card).queryByTestId("grape-sources")).toBeNull();
  });

  it("ends the ladder with the vineyard, and names it under the heading", () => {
    show(fromFixture(fixture("vennaro-barolo-2016")));
    expect(screen.getByTestId("place-ladder")).toHaveTextContent("Italy › Piedmont › Langhe › Barolo › Cannubi");
    expect(screen.getByText("Cannubi · Barolo · Piedmont · Italy")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "About Barolo" })).toBeInTheDocument();
  });

  it("lists where the grapes come from for a wine labeled with a whole state, each linked to its source", () => {
    const blend = fixture("harbor-light-cabernet-2021");
    const page = fromFixture(blend);
    show({ ...page, report: { ...page.report, research: { ...page.report.research!, grapeSources: blend.research.grapeSources ?? [] } } });
    const areas = screen.getByTestId("grape-sources");
    expect(within(areas).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      blend.research.grapeSources!.map((entry) => [entry.area, entry.source!.url]),
    );
    expect(areas).toHaveTextContent("The label names a wider area because the wine blends grapes from these.");
    // The label's own place is not narrowed.
    expect(screen.getByTestId("place-ladder")).toHaveTextContent(/^United States › California$/);
  });

  it("is left out for a wine that names only its country", () => {
    show(fromFixture(fixture("villa-serena-sparkling-nv")));
    expect(screen.queryByRole("region", { name: "Where it comes from" })).toBeNull();
  });
});

describe("details that research filled in", () => {
  it("says which details are from research, not the label", () => {
    show(fromFixture(firstOnRung(1), { fromResearch: ["region", "country", "grapes"] }));
    expect(screen.getByTestId("from-research")).toHaveTextContent("The region, country and grapes are from research, not the label.");
  });

  it("says nothing when every detail is the person's own", () => {
    show(fromFixture(firstOnRung(1)));
    expect(screen.queryByTestId("from-research")).toBeNull();
  });
});
