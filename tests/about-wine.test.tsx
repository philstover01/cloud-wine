import { placeLadder } from "@/lib/origins/ladder";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { WinePage } from "@/components/WinePage";
import { STUB_FIXTURES, type StubFixture } from "@/lib/ai/stub/fixtures";
import type { WineProfile } from "@/lib/ai/types";
import type { ResearchEntry, ResearchReport } from "@/lib/research/report";
import { drinkStatus } from "@/lib/research/status";
import type { WinePageData } from "@/lib/wines/page";

const TODAY = new Date(2026, 11, 4);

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

function wineFrom(fixture: StubFixture, changes: Partial<ResearchEntry> = {}): WinePageData {
  const { readyFrom, peak, drinkBy, rung, confidence, reason, sources, profile } = fixture.research;
  const research: ResearchEntry = {
    id: 1,
    readyFrom,
    peak,
    drinkBy,
    rung,
    confidence,
    reason,
    sources: [...sources],
    profile: profile ?? null,
    createdAt: "2026-12-01T12:00:00.000Z",
    ...changes,
  };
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
    report: { ...NO_REPORT, state: "done", status: drinkStatus(window, TODAY), window, research, history: [research] },
    bottles: [],
    events: [],
  };
}

const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;
const show = (wine: WinePageData) => render(<WinePage wine={wine} today={TODAY} />);
const aboutCard = () => screen.queryByRole("region", { name: "About this wine" });

describe("About this wine", () => {
  it("shows the style, taste, producer and foods from the research", () => {
    const barolo = fixture("vennaro-barolo-2016");
    const profile = barolo.research.profile!;
    show(wineFrom(barolo));

    const card = aboutCard()!;
    expect(card).toBeInTheDocument();
    expect(within(card).getByText(profile.style!)).toBeInTheDocument();
    expect(within(card).getByText(profile.taste!)).toBeInTheDocument();
    expect(within(card).getByRole("heading", { name: "The producer" })).toBeInTheDocument();
    expect(within(card).getByText(profile.producer!)).toBeInTheDocument();
    expect(within(card).getByRole("heading", { name: "Good with" })).toBeInTheDocument();
    expect(within(card).getByText(profile.foods.join(" · "))).toBeInTheDocument();
    expect(within(card).getByText(/In our own words.*sources are listed under the drinking window/)).toBeInTheDocument();
    // The sources stay in one place: the drinking window card.
    expect(within(card).queryAllByRole("link")).toEqual([]);
  });

  it("sits above the drinking window", () => {
    show(wineFrom(fixture("vennaro-barolo-2016")));
    const about = aboutCard()!;
    const window = screen.getByRole("region", { name: "Drinking window" });
    expect(about.compareDocumentPosition(window) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("leaves out the producer line when the research said nothing about the producer", () => {
    const douro = fixture("marvao-douro-2020");
    show(wineFrom(douro));
    const card = aboutCard()!;
    expect(within(card).getByText(douro.research.profile!.style!)).toBeInTheDocument();
    expect(within(card).queryByRole("heading", { name: "The producer" })).toBeNull();
  });

  it("shows only the parts there are", () => {
    const only: WineProfile = { style: null, taste: null, producer: null, foods: ["Roast chicken", "Mushrooms"] };
    show(wineFrom(fixture("vennaro-barolo-2016"), { profile: only, sources: [] }));
    const card = aboutCard()!;
    expect(within(card).getByText("Roast chicken · Mushrooms")).toBeInTheDocument();
    expect(within(card).queryByRole("heading", { name: "The producer" })).toBeNull();
    expect(within(card).getByText("In our own words, from the research.")).toBeInTheDocument();
  });

  it("is left out when the research found nothing reliable", () => {
    const rose = fixture("casa-lumera-rose-2024");
    show(wineFrom(rose));
    expect(aboutCard()).toBeNull();
    expect(screen.getByRole("region", { name: "Drinking window" })).toBeInTheDocument();
  });

  it("is left out for an empty profile, an older row with none, and a wine not yet researched", () => {
    const barolo = fixture("vennaro-barolo-2016");
    const { unmount } = show(wineFrom(barolo, { profile: { style: null, taste: null, producer: null, foods: [] } }));
    expect(aboutCard()).toBeNull();
    unmount();

    const older = wineFrom(barolo);
    delete older.report.research!.profile;
    const second = show(older);
    expect(aboutCard()).toBeNull();
    second.unmount();

    show({ ...wineFrom(barolo), report: NO_REPORT });
    expect(aboutCard()).toBeNull();
  });

  it("shows the newest research's profile, so research again refreshes it", () => {
    const barolo = fixture("vennaro-barolo-2016");
    const newer = { ...barolo.research.profile!, taste: "A fresher look at it, in new words for this test." };
    show(wineFrom(barolo, { profile: newer }));
    expect(within(aboutCard()!).getByText(newer.taste)).toBeInTheDocument();
    expect(within(aboutCard()!).queryByText(barolo.research.profile!.taste!)).toBeNull();
  });
});
