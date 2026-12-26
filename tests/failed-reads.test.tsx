import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ConfirmBottle } from "@/components/ConfirmBottle";
import { RapidAdd } from "@/components/RapidAdd";
import { WalkTheRack } from "@/components/WalkTheRack";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import type { CabinetPicture } from "@/lib/cabinet/layout";
import { newWalk, walkRecord, walkRemove, walkStop } from "@/lib/cabinet/walk";
import { readLabel } from "@/lib/labels/read";
import { READ_FAIL_REASONS, type ReadFailure, readFailedWords } from "@/lib/labels/reasons";

const label = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!.label;
const barolo = label("vennaro-barolo-2016");
const gevrey = label("trois-merles-gevrey-2019");
const photo = (n: number) => `2026/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;

const picture: CabinetPicture = {
  cabinets: [
    { id: 1, name: "Wine cabinet", sections: [{ id: 10, name: "Left rack", rows: [{ id: 100, number: 1, across: 1, depth: 3, bin: null }, { id: 101, number: 2, across: 1, depth: 1, bin: null }] }] },
  ],
  placed: [],
};

type Reply = { status: number; body: unknown };
const good = (details: unknown): Reply => ({ status: 200, body: { details } });
const bad = (reason: string, status = 422, extra = {}): Reply => ({ status, body: { error: "The server's own words.", reason, ...extra } });

/** Uploads answer with photo 1, 2, …; label reads answer from `reads` in the order asked, the last one over and over. */
function server(reads: (Reply | "offline")[], options: { holdUploads?: boolean } = {}) {
  const calls: string[] = [];
  const held: (() => void)[] = [];
  let uploads = 0;
  let read = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      let reply: Reply | "offline";
      if (url === "/api/photos") {
        const id = photo(++uploads);
        calls.push("upload");
        if (options.holdUploads) await new Promise<void>((resolve) => held.push(resolve));
        reply = { status: 201, body: { id } };
      } else if (url === "/api/labels/read") {
        calls.push(`read ${JSON.parse(String(init?.body)).photoId}`);
        reply = reads[Math.min(read++, reads.length - 1)];
      } else if (method === "DELETE") {
        calls.push(`delete ${url.replace("/api/photos/", "")}`);
        reply = { status: 200, body: { removed: true } };
      } else throw new Error(`Unexpected request: ${method} ${url}`);
      if (reply === "offline") throw new TypeError("Failed to fetch");
      const { status, body } = reply;
      return { ok: status < 300, status, json: async () => body };
    }),
  );
  return { calls, release: () => held.splice(0).forEach((go) => go()) };
}

const prepare = async (file: Blob) => file;
const file = () => new File(["x"], "label.jpg", { type: "image/jpeg" });
const pick = (input: HTMLElement) => fireEvent.change(input, { target: { files: [file()] } });

/** Each screen with one photographed bottle on it. */
const SCREENS = {
  "the confirm screen": async () => {
    render(<ConfirmBottle photoId={photo(1)} prepare={prepare} retryMs={0} />);
  },
  "Add several bottles": async () => {
    render(<RapidAdd prepare={prepare} retryMs={0} />);
    pick(screen.getByLabelText("Take the first photo"));
  },
  "Walk the rack": async () => {
    render(<WalkTheRack picture={picture} prepare={prepare} retryMs={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    pick(screen.getByLabelText("Take the photo"));
  },
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  router.replace.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const FAILURES: ReadFailure[] = [...READ_FAIL_REASONS.map((reason) => ({ reason })), { reason: "sign_in", again: true }];

describe.each(Object.entries(SCREENS))("a label that did not read, on %s", (name, open) => {
  it.each(FAILURES)("says why in plain words: %o", async (failure) => {
    server([bad(failure.reason, 422, failure.again ? { again: true } : {})]);
    await open();
    expect(await screen.findByText(readFailedWords(failure))).toBeInTheDocument();
    // The screen chooses the words, and all three ways on are there.
    expect(screen.queryByText(/The server's own words/)).toBeNull();
    expect(screen.getByLabelText(/^Retake/)).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Read again/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Remove/ })).toBeEnabled();
  });

  it("says so when Cloud Wine itself did not answer", async () => {
    server(["offline"]);
    await open();
    expect(await screen.findByText(readFailedWords({ reason: "offline" }))).toBeInTheDocument();
  });

  it("reads the same photo again", async () => {
    const { calls } = server([bad("label"), good(barolo)]);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /^Read again/ }));
    await waitFor(() => expect(screen.queryByText(readFailedWords({ reason: "label" }))).toBeNull());
    await waitFor(() => expect(calls.filter((call) => call.startsWith("read"))).toEqual([`read ${photo(1)}`, `read ${photo(1)}`]));
  });

  it("deletes the stored photo when it is removed", async () => {
    const { calls } = server([bad("label")]);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /^Remove/ }));
    await waitFor(() => expect(calls).toContain(`delete ${photo(1)}`));
    if (name === "the confirm screen") await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    else expect(screen.queryByText(readFailedWords({ reason: "label" }))).toBeNull();
  });

  it("tries a timeout once more by itself, then calls it failed", async () => {
    const { calls } = server([bad("timeout", 504)]);
    await open();
    expect(await screen.findByText(readFailedWords({ reason: "timeout" }))).toBeInTheDocument();
    expect(calls.filter((call) => call.startsWith("read"))).toHaveLength(2);
  });
});

describe("readLabel", () => {
  it.each([
    ["a timeout", bad("timeout", 504), 2],
    ["a label reader that is down", bad("unavailable", 502), 2],
    ["a 5xx with no reason", { status: 500, body: null }, 2],
    ["a spent plan", bad("usage_limit", 429), 1],
    ["a label nobody can make out", bad("label"), 1],
    ["a photo that will not open", bad("photo"), 1],
    ["no label reader set up", bad("not_set_up", 503), 1],
  ])("%s", async (_what, reply, asked) => {
    const { calls } = server([reply]);
    expect((await readLabel(photo(1), { retryMs: 0 })).ok).toBe(false);
    expect(calls).toHaveLength(asked);
  });

  it("is read when the second try works", async () => {
    server([bad("timeout", 504), good(barolo)]);
    expect(await readLabel(photo(1), { retryMs: 0 })).toEqual({ ok: true, details: barolo });
  });

  it("never guesses at a time", () => {
    for (const failure of [...FAILURES, { reason: "offline" } as const]) {
      expect(readFailedWords(failure)).not.toMatch(/\d|minute|hour/);
    }
    expect(readFailedWords({ reason: "usage_limit" })).toMatch(/Try again later\.$/);
  });
});

describe("Add several bottles: while still shooting", () => {
  const rows = () => within(screen.getByRole("list", { name: "Bottles photographed" })).getAllByRole("listitem");
  const shoot = () => pick(screen.getByLabelText(/Take the (first|next) photo/));

  it("offers the three on every photo, read or not", async () => {
    server([good(barolo), bad("label")]);
    render(<RapidAdd prepare={prepare} retryMs={0} />);
    shoot();
    shoot();
    await waitFor(() => expect(rows()[1]).toHaveTextContent("Not read"));
    expect(rows()[0]).toHaveTextContent("Castello Vennaro Rocche Alte 2016");
    for (const [n, row] of rows().entries()) {
      expect(within(row).getByLabelText(`Retake bottle ${n + 1}`)).toBeEnabled();
      expect(within(row).getByRole("button", { name: `Read again bottle ${n + 1}` })).toBeEnabled();
      expect(within(row).getByRole("button", { name: `Remove bottle ${n + 1}` })).toBeEnabled();
    }
  });

  it("a retake keeps its place in the list, is read again, and the old photo is deleted", async () => {
    const { calls } = server([bad("label"), good(barolo), good(gevrey)]);
    render(<RapidAdd prepare={prepare} retryMs={0} />);
    shoot();
    shoot();
    await waitFor(() => expect(rows()[1]).toHaveTextContent("Castello Vennaro"));

    pick(within(rows()[0]).getByLabelText("Retake bottle 1"));
    await waitFor(() => expect(rows()[0]).toHaveTextContent("Domaine des Trois Merles Clos du Verger 2019"));
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toHaveTextContent("Castello Vennaro");
    expect(rows()[0].querySelector("img")).toHaveAttribute("src", `/api/photos/${photo(3)}`);
    // Only after the new one is safely stored.
    expect(calls.indexOf(`delete ${photo(1)}`)).toBeGreaterThan(calls.lastIndexOf("upload"));
  });

  it("a photo removed while it is still being saved is deleted once it arrives, and never read", async () => {
    const { calls, release } = server([good(barolo)], { holdUploads: true });
    render(<RapidAdd prepare={prepare} retryMs={0} />);
    shoot();
    await waitFor(() => expect(calls).toEqual(["upload"]));
    fireEvent.click(within(rows()[0]).getByRole("button", { name: "Remove bottle 1" }));
    expect(screen.queryByRole("list", { name: "Bottles photographed" })).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(calls).toEqual(["upload", `delete ${photo(1)}`]));
  });

  it("keeps the reason across a reload of the page", async () => {
    server([bad("usage_limit", 429)]);
    const visit = render(<RapidAdd prepare={prepare} retryMs={0} />);
    shoot();
    await screen.findByText(readFailedWords({ reason: "usage_limit" }));
    visit.unmount();
    const { calls } = server([good(barolo)]);
    render(<RapidAdd prepare={prepare} retryMs={0} />);
    expect(await screen.findByText(readFailedWords({ reason: "usage_limit" }))).toBeInTheDocument();
    expect(calls).toEqual([]);
  });
});

describe("Walk the rack: a photo that did not read", () => {
  const place = () => screen.getByRole("heading", { level: 2 });
  const shoot = () => pick(screen.getByLabelText("Take the photo"));

  it("a retake keeps the place, and the walk stays where it is", async () => {
    const { calls } = server([bad("label"), good(gevrey)]);
    render(<WalkTheRack picture={picture} prepare={prepare} retryMs={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    shoot();
    const retake = await screen.findByLabelText("Retake Left rack · row 1 · front");
    const walked = screen.getByRole("list", { name: "Just walked" });
    // The picture and the buttons fill a small phone, so a link goes to the photo.
    expect(screen.getByRole("link", { name: "1 photo needs a look" })).toHaveAttribute("href", `#${walked.id}`);
    pick(retake);
    await waitFor(() => expect(walked).toHaveTextContent("Left rack · row 1 · frontDomaine des Trois Merles"));
    expect(screen.queryByRole("link", { name: "1 photo needs a look" })).toBeNull();
    expect(place()).toHaveTextContent("Left rack · row 1 Second back");
    expect(calls).toContain(`delete ${photo(1)}`);
  });

  it("removing the last photo goes back to its place, with the bottles that repeated it", async () => {
    server([bad("label")]);
    render(<WalkTheRack picture={picture} prepare={prepare} retryMs={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    shoot();
    fireEvent.click(screen.getByRole("button", { name: "Same wine as the last one" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Remove Left rack/ }));
    expect(place()).toHaveTextContent("Left rack · row 1 Front");
    expect(screen.getByText("Removed, with the bottle marked as the same wine.")).toBeInTheDocument();
  });

  it("walkRemove frees the places and leaves other photos alone", () => {
    const section = picture.cabinets[0].sections[0];
    let walk = newWalk(10, 1);
    walk = walkRecord(section, walk, [], "photo", "a");
    walk = walkRecord(section, walk, [], "photo", "b");
    walk = walkRecord(section, walk, [], "same", "c");
    expect(walkRemove(walk, "a").entries.map((entry) => entry.key)).toEqual(["b", "c"]);
    const without = walkRemove(walk, "b");
    expect(without.entries.map((entry) => entry.key)).toEqual(["a"]);
    expect(walkStop(section, without, [])).toMatchObject({ rowId: 100, depth: 2 });
    const saved = { ...walk, entries: walk.entries.map((entry) => ({ ...entry, saved: true })) };
    expect(walkRemove(saved, "b")).toBe(saved);
  });
});
