import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { AddMore } from "@/components/AddMore";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { PlaceStep } from "@/components/PlaceStep";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { type CabinetPicture, type LayoutRow, SECTION_EXAMPLES } from "@/lib/cabinet/layout";

const PHOTO = "2026/3f0c1a52-8f6d-4c0e-9a55-2f7f4f1f0a11.jpg";
const barolo = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!.label;

type Reply = { ok: boolean; status?: number; body: unknown };

/** Answers each address with its reply and records what was sent. Anything else fails, as /api/cabinet does here. */
function stubApi(replies: Record<string, Reply>) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // Read in the background when the screen opens: no bottle here is waiting for a place.
      if (url === "/api/cabinet/unplaced") return { ok: true, status: 200, json: async () => ({ hasRacks: false, wines: [] }) };
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      const reply = replies[url];
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      return { ok: reply.ok, status: reply.status ?? (reply.ok ? 200 : 500), json: async () => reply.body };
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

describe("how many bottles, on the confirm screen", () => {
  it("sits just above Add to the cellar, starts at 1, and sends the count", async () => {
    const calls = stubApi({
      "/api/labels/read": { ok: true, body: { details: barolo } },
      "/api/bottles": { ok: true, status: 201, body: { wineId: 4, bottleId: 7, bottleIds: [7, 8, 9], added: 3, matched: false, bottlesInCellar: 3 } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);
    const count = (await screen.findByLabelText("How many bottles?")) as HTMLInputElement;
    expect(count).toHaveValue("1");
    // In the bar at the foot of the screen, before the button, so it is seen without scrolling.
    const button = screen.getByRole("button", { name: "Add to the cellar" });
    expect(count.closest(".sticky")).toBe(button.closest(".sticky"));
    expect(count.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const step of screen.getAllByRole("button", { name: /One (more|fewer)/ })) expect(step.className).toMatch(/\bh-12\b/);

    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    expect(count).toHaveValue("3");
    fireEvent.click(button);

    expect(await screen.findByText("3 bottles added. A new wine for the list.")).toBeInTheDocument();
    expect(calls.find((call) => call.url === "/api/bottles")?.body).toMatchObject({ photoId: PHOTO, quantity: 3 });
  });

  it("gives the new total when the wine was already on the list", async () => {
    stubApi({
      "/api/labels/read": { ok: true, body: { details: barolo } },
      "/api/bottles": { ok: true, status: 201, body: { wineId: 4, bottleIds: [7, 8, 9], added: 3, matched: true, bottlesInCellar: 5 } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);
    fireEvent.change(await screen.findByLabelText("How many bottles?"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));
    expect(await screen.findByText("3 bottles added, now 5 in the cellar.")).toBeInTheDocument();
  });

  it("names a count that is not 1 to 99, and sends nothing", async () => {
    const calls = stubApi({ "/api/labels/read": { ok: true, body: { details: barolo } } });
    render(<ConfirmBottle photoId={PHOTO} />);
    fireEvent.change(await screen.findByLabelText("How many bottles?"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));
    expect(screen.getByLabelText("How many bottles?")).toHaveAccessibleDescription("Add at least one bottle.");
    expect(calls.map((call) => call.url)).toEqual(["/api/labels/read"]);
  });
});

describe("add more of this wine, on the wine page", () => {
  it("adds bottles with the stepper and says the new total", async () => {
    const calls = stubApi({
      "/api/wines/4/bottles": { ok: true, status: 201, body: { wineId: 4, added: 2, bottleIds: [10, 11], bottlesInCellar: 5 } },
    });
    render(<AddMore wineId={4} />);
    expect(screen.getByRole("heading", { name: "Add more of this wine" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add bottles" }));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));

    expect(await screen.findByText("2 bottles added, now 5 in the cellar.")).toBeInTheDocument();
    expect(calls.find((call) => call.url === "/api/wines/4/bottles")?.body).toEqual({ quantity: 2 });
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe("placing several bottles added together", () => {
  const rows: LayoutRow[] = SECTION_EXAMPLES[0].rows.map((shape, index) => ({ ...shape, id: 100 + index, number: index + 1 }));
  const picture: CabinetPicture = { cabinets: [{ id: 1, name: "Wine cabinet", sections: [{ id: 10, name: "Left rack", rows }] }], placed: [] };

  it("puts the group in consecutive places from the one chosen, and says when the row ran out", async () => {
    const calls = stubApi({
      "/api/bottles/places": {
        ok: true,
        body: {
          placed: [
            { bottleId: 1, position: { rowId: 100, across: 2, depth: 2 }, address: "Left rack, row 1, right side, second back" },
            { bottleId: 2, position: { rowId: 100, across: 2, depth: 3 }, address: "Left rack, row 1, right side, third back" },
          ],
          stopped: "row-end",
          rowNumber: 1,
        },
      },
    });
    render(
      <PlaceStep
        bottles={[1, 2, 3].map((bottleId) => ({ bottleId, wineId: 3, group: PHOTO }))}
        readPicture={async () => picture}
      />,
    );
    expect(await screen.findByText(/All 3\. Pick where the first one goes; the others follow in order\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Row 1,/ }));
    fireEvent.click(screen.getByRole("radio", { name: "right side, second back: free" }));
    fireEvent.click(screen.getByRole("button", { name: "Put it in Left rack, row 1, right side, second back" }));

    expect(await screen.findByText("2 placed: row 1 has no more places from there, so place the last one by hand.")).toBeInTheDocument();
    expect(calls[0]).toEqual({ url: "/api/bottles/places", body: { bottleIds: [1, 2, 3], rowId: 100, across: 2, depth: 2 } });
    expect(screen.getByText("Bottle 2: Left rack, row 1, right side, third back")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/^Bottle 3 of 3/)).toBeInTheDocument());
  });
});
