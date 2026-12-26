import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { RapidAdd } from "@/components/RapidAdd";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { MAX_RAPID_ADD } from "@/lib/cellar/limits";
import AddPage from "@/app/add/page";

const label = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!.label;
const barolo = label("vennaro-barolo-2016");
const gevrey = label("trois-merles-gevrey-2019");

type Reply = { ok: boolean; body: unknown };
type Deferred = { promise: Promise<Reply>; resolve: (reply: Reply) => void };
const deferred = (): Deferred => {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((r) => (resolve = r));
  return { promise, resolve };
};

/**
 * A stand-in server. Uploads answer at once with photo ids p1, p2, …; label
 * reads answer from `reads` in the order asked (a Deferred holds one back);
 * the batch save answers with `save`.
 */
function stubServer(options: { reads?: (Reply | Deferred)[]; save?: Reply; uploads?: Reply[] } = {}) {
  const calls: { url: string; body: unknown }[] = [];
  let uploads = 0;
  let reads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      let reply: Reply | undefined;
      if (url === "/api/photos") {
        calls.push({ url, body: init?.body });
        const n = ++uploads;
        reply = options.uploads?.[n - 1] ?? { ok: true, body: { id: photo(n) } };
      } else {
        calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (url === "/api/labels/read") {
          const next = options.reads?.[reads++] ?? { ok: true, body: { details: barolo } };
          reply = "promise" in next ? await next.promise : next;
        } else if (url === "/api/bottles/batch") {
          reply = options.save;
        } else if (url.startsWith("/api/photos/") && init?.method === "DELETE") {
          reply = { ok: true, body: { removed: true } };
        }
      }
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      return { ok: reply.ok, status: reply.ok ? 200 : 500, json: async () => reply.body };
    }),
  );
  return calls;
}

const photo = (n: number) => `2026/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;
const read = (details: unknown): Reply => ({ ok: true, body: { details } });
const prepare = async (file: Blob) => file;
const camera = () => screen.getByLabelText(/Take the (first|next) photo/) as HTMLInputElement;
const shoot = () =>
  fireEvent.change(camera(), {
    target: { files: [new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG.jpg", { type: "image/jpeg" })] },
  });
const statuses = () =>
  within(screen.getByRole("list", { name: "Bottles photographed" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector<HTMLElement>("[data-step]")!);
const card = (n: number, of: number) => within(screen.getByRole("group", { name: `Bottle ${n} of ${of}` }));
const sent = (calls: { url: string; body: unknown }[], url: string) => calls.filter((call) => call.url === url);

/** Photographs `count` bottles, waits for the labels, and opens the check screen. */
async function shootAndCheck(count: number) {
  for (let n = 0; n < count; n++) shoot();
  await waitFor(() => expect(statuses().filter((item) => /Read$/.test(item.textContent ?? ""))).toHaveLength(count));
  fireEvent.click(screen.getByRole("button", { name: count === 1 ? "Check 1 bottle" : `Check ${count} bottles` }));
}

beforeEach(() => window.sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("rapid add", () => {
  it("is on the Add screen, one tap from the bar at the top", async () => {
    render(await AddPage({ searchParams: Promise.resolve({}) }));
    const link = screen.getByRole("link", { name: "Add several in a row" });
    expect(link).toHaveAttribute("href", "/add/several");
    expect(link).toHaveClass("min-h-12");
  });

  it("opens the rear camera straight from a button a thumb can hit", () => {
    render(<RapidAdd prepare={prepare} />);
    expect(camera()).toHaveAttribute("type", "file");
    expect(camera()).toHaveAttribute("capture", "environment");
    const button = screen.getByText("Take the first photo");
    expect(button.tagName).toBe("LABEL");
    expect(button).toHaveClass("min-h-14", "w-full");
    expect(screen.queryByRole("button", { name: /^Check/ })).not.toBeInTheDocument();
  });

  it("keeps shooting while labels are read in the background, one at a time", async () => {
    const first = deferred();
    const calls = stubServer({ reads: [first, read(gevrey), read(barolo)] });
    render(<RapidAdd prepare={prepare} />);

    shoot();
    await waitFor(() => expect(statuses()[0]).toHaveTextContent("Reading…"));
    // The camera is free again before the first label is back.
    expect(camera()).toBeEnabled();
    shoot();
    shoot();
    await waitFor(() => expect(sent(calls, "/api/photos")).toHaveLength(3));
    await waitFor(() => expect(statuses()).toHaveLength(3));
    await waitFor(() => expect(statuses()[2]).toHaveTextContent("Reading…"));
    // Only the first label has been asked for so far.
    expect(sent(calls, "/api/labels/read").map((call) => call.body)).toEqual([{ photoId: photo(1) }]);

    first.resolve(read(barolo));
    await waitFor(() => expect(statuses().map((item) => item.textContent)).toEqual(Array(3).fill(expect.stringMatching(/Read$/))));
    expect(sent(calls, "/api/labels/read").map((call) => call.body)).toEqual([
      { photoId: photo(1) },
      { photoId: photo(2) },
      { photoId: photo(3) },
    ]);
    expect(screen.getByRole("button", { name: "Check 3 bottles" })).toBeEnabled();
  });

  it("checks the batch on one screen, each bottle editable with its vintage flagged", async () => {
    stubServer({ reads: [read(barolo), read(gevrey)] });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);

    expect(screen.getByRole("heading", { name: "Check the labels" })).toBeInTheDocument();
    expect(card(1, 2).getByLabelText("Producer")).toHaveValue("Castello Vennaro");
    expect(card(1, 2).getByLabelText("Vintage")).toHaveValue("2016");
    expect(card(2, 2).getByLabelText("Producer")).toHaveValue("Domaine des Trois Merles");
    expect(card(2, 2).getByLabelText("Wine")).toHaveValue("Clos du Verger");
    expect(card(2, 2).getByText("Double-check")).toBeInTheDocument();
    expect(card(2, 2).getByRole("checkbox", { name: /Non-vintage/ })).not.toBeChecked();

    // The rest of the details are a tap away.
    const more = card(2, 2).getByRole("button", { name: "More details" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(card(2, 2).getByRole("button", { name: "Fewer details" })).toHaveAttribute("aria-expanded", "true");
    expect(card(2, 2).getByLabelText("Appellation")).toHaveValue("Gevrey-Chambertin");
    expect(card(2, 2).getByLabelText("Color")).toHaveValue("red");
  });

  it("adds the whole batch at once, with corrections, and says what was added", async () => {
    const calls = stubServer({
      reads: [read(barolo), read(gevrey), read(barolo)],
      save: {
        ok: true,
        body: {
          wines: [
            { wineId: 1, producer: "Castello Vennaro", name: "Rocche Alte", vintage: 2016, added: 2, bottlesInCellar: 3 },
            { wineId: 2, producer: "Domaine des Trois Merles", name: "Clos du Verger", vintage: 2018, added: 1, bottlesInCellar: 1 },
          ],
        },
      },
    });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(3);

    fireEvent.change(card(2, 3).getByLabelText("Vintage"), { target: { value: "2018" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 3 bottles to the cellar" }));

    expect(await screen.findByRole("heading", { name: "3 bottles added to the cellar" })).toBeInTheDocument();
    // Each wine opens its page, where its research shows up.
    expect(screen.getByRole("link", { name: /Castello Vennaro/ })).toHaveAttribute("href", "/wines/1");
    expect(screen.getByRole("link", { name: /Domaine des Trois Merles/ })).toHaveAttribute("href", "/wines/2");
    const [save] = sent(calls, "/api/bottles/batch");
    expect(save.body).toEqual({
      bottles: [
        { photoId: photo(1), wine: barolo, quantity: 1 },
        { photoId: photo(2), wine: { ...gevrey, subRegion: null, vineyard: null, vintage: 2018 }, quantity: 1 },
        { photoId: photo(3), wine: barolo, quantity: 1 },
      ],
    });
    expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument();
    expect(screen.getByText("2 bottles added · 3 in the cellar")).toBeInTheDocument();
    expect(screen.getByText("1 bottle added · 1 in the cellar")).toBeInTheDocument();

    // Another round starts empty.
    fireEvent.click(screen.getByRole("button", { name: "Add more bottles" }));
    expect(screen.getByText("Take the first photo")).toBeInTheDocument();
  });

  it("a label that could not be read can be typed in", async () => {
    stubServer({ reads: [{ ok: false, body: { error: "", reason: "busy" } }] });
    render(<RapidAdd prepare={prepare} />);
    shoot();
    await waitFor(() => expect(statuses()[0]).toHaveTextContent("Not read"));
    fireEvent.click(screen.getByRole("button", { name: "Check 1 bottle" }));

    expect(card(1, 1).getByText(/Label reading is busy right now/)).toBeInTheDocument();
    expect(card(1, 1).getByLabelText("Producer")).toHaveValue("");
    expect(card(1, 1).getByLabelText("Producer")).toBeEnabled();
  });

  it("does not overwrite what was typed when a slow label read comes back", async () => {
    const slow = deferred();
    stubServer({ reads: [slow] });
    render(<RapidAdd prepare={prepare} />);
    shoot();
    await waitFor(() => expect(statuses()[0]).toHaveTextContent("Reading…"));
    fireEvent.click(screen.getByRole("button", { name: "Check 1 bottle" }));

    expect(card(1, 1).getByRole("status")).toHaveTextContent("Reading the label…");
    fireEvent.change(card(1, 1).getByLabelText("Producer"), { target: { value: "Typed by hand" } });
    slow.resolve(read(barolo));

    await waitFor(() => expect(card(1, 1).queryByText("Reading the label…")).not.toBeInTheDocument());
    expect(card(1, 1).getByLabelText("Producer")).toHaveValue("Typed by hand");
  });

  it("holds the batch back, naming the bottles that need another look", async () => {
    const calls = stubServer({ reads: [read(barolo), read(gevrey)] });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);

    fireEvent.change(card(2, 2).getByLabelText("Producer"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 2 bottles to the cellar" }));

    expect(await screen.findByText("1 bottle needs another look.")).toBeInTheDocument();
    expect(card(2, 2).getByLabelText("Producer")).toHaveAttribute("aria-invalid", "true");
    expect(card(1, 2).getByLabelText("Producer")).toHaveAttribute("aria-invalid", "false");
    expect(sent(calls, "/api/bottles/batch")).toHaveLength(0);
  });

  it("shows the server's objections on the right bottle and keeps the batch", async () => {
    stubServer({
      reads: [read(barolo), read(gevrey)],
      save: { ok: false, body: { error: "Some details need another look.", fields: { 1: { region: "Keep this under 200 characters." } } } },
    });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);
    fireEvent.click(screen.getByRole("button", { name: "Add 2 bottles to the cellar" }));

    expect(await screen.findByText("Some details need another look.")).toBeInTheDocument();
    // The field with the problem was folded away; it is opened.
    expect(card(2, 2).getByLabelText("Region")).toHaveAttribute("aria-invalid", "true");
    expect(card(2, 2).getByText("Keep this under 200 characters.")).toBeVisible();
    expect(card(1, 2).getByLabelText("Producer")).toHaveValue("Castello Vennaro");
  });

  it("takes a count for each photo, so one photo can stand for several of the same wine", async () => {
    const calls = stubServer({
      reads: [read(barolo), read(gevrey)],
      save: {
        ok: true,
        body: {
          wines: [
            { wineId: 1, producer: "Castello Vennaro", name: "Rocche Alte", vintage: 2016, added: 3, bottlesInCellar: 3 },
            { wineId: 2, producer: "Domaine des Trois Merles", name: "Clos du Verger", vintage: 2019, added: 1, bottlesInCellar: 1 },
          ],
        },
      },
    });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);

    expect(card(1, 2).getByLabelText("How many bottles?")).toHaveValue("1");
    fireEvent.change(card(1, 2).getByLabelText("How many bottles?"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 4 bottles to the cellar" }));

    expect(await screen.findByRole("heading", { name: "4 bottles added to the cellar" })).toBeInTheDocument();
    const body = sent(calls, "/api/bottles/batch")[0].body as { bottles: { quantity: number }[] };
    expect(body.bottles.map((one) => one.quantity)).toEqual([3, 1]);
  });

  it("a bottle can be removed before the batch is added", async () => {
    const calls = stubServer({
      reads: [read(barolo), read(gevrey)],
      save: { ok: true, body: { wines: [{ wineId: 2, producer: "Domaine des Trois Merles", name: "Clos du Verger", vintage: 2019, added: 1, bottlesInCellar: 1 }] } },
    });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);

    fireEvent.click(card(1, 2).getByRole("button", { name: /Remove/ }));
    expect(card(1, 1).getByLabelText("Producer")).toHaveValue("Domaine des Trois Merles");
    fireEvent.click(screen.getByRole("button", { name: "Add 1 bottle to the cellar" }));

    expect(await screen.findByRole("heading", { name: "1 bottle added to the cellar" })).toBeInTheDocument();
    expect(sent(calls, "/api/bottles/batch")[0].body).toEqual({ bottles: [{ photoId: photo(2), wine: { ...gevrey, subRegion: null, vineyard: null }, quantity: 1 }] });
  });

  it("a photo that did not save says so and is left out of the batch", async () => {
    stubServer({ uploads: [{ ok: false, body: { error: "That photo is too large. Try taking it again." } }] });
    render(<RapidAdd prepare={prepare} />);
    shoot();
    await waitFor(() => expect(statuses()[0]).toHaveTextContent("Not saved"));
    expect(screen.getByText("That photo is too large. Try taking it again.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Check/ })).not.toBeInTheDocument();

    shoot();
    await waitFor(() => expect(statuses()[1]).toHaveTextContent(/Read$/));
    expect(screen.getByRole("button", { name: "Check 1 bottle" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove bottle 1" }));
    expect(statuses()).toHaveLength(1);
  });

  it("picks the round back up if the phone reloads the page", async () => {
    stubServer({ reads: [read(barolo), read(gevrey)] });
    const firstVisit = render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(2);
    fireEvent.change(card(1, 2).getByLabelText("Vintage"), { target: { value: "2015" } });
    await waitFor(() => expect(window.sessionStorage.getItem("cloud-wine:rapid-add")).toContain("2015"));
    firstVisit.unmount();

    const calls = stubServer();
    render(<RapidAdd prepare={prepare} />);
    await waitFor(() => expect(statuses()).toHaveLength(2));
    // Labels already read are not read again.
    expect(sent(calls, "/api/labels/read")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Check 2 bottles" }));
    expect(card(1, 2).getByLabelText("Vintage")).toHaveValue("2015");
    expect(card(2, 2).getByLabelText("Producer")).toHaveValue("Domaine des Trois Merles");
  });

  it("forgets the round once it is in the cellar", async () => {
    stubServer({ save: { ok: true, body: { wines: [{ wineId: 1, producer: "Castello Vennaro", name: "Rocche Alte", vintage: 2016, added: 1, bottlesInCellar: 1 }] } } });
    render(<RapidAdd prepare={prepare} />);
    await shootAndCheck(1);
    await waitFor(() => expect(window.sessionStorage.getItem("cloud-wine:rapid-add")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add 1 bottle to the cellar" }));
    await screen.findByRole("heading", { name: "1 bottle added to the cellar" });
    expect(window.sessionStorage.getItem("cloud-wine:rapid-add")).toBeNull();
  });

  it(`stops at ${MAX_RAPID_ADD} bottles a round`, async () => {
    stubServer();
    render(<RapidAdd prepare={prepare} />);
    for (let n = 0; n < MAX_RAPID_ADD; n++) shoot();
    await waitFor(() => expect(statuses()).toHaveLength(MAX_RAPID_ADD));
    expect(camera()).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(`That is ${MAX_RAPID_ADD} bottles.`);
  });
});
