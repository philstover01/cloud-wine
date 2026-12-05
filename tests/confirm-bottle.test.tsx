import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ConfirmBottle } from "@/components/ConfirmBottle";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";

const PHOTO = "2026/3f0c1a52-8f6d-4c0e-9a55-2f7f4f1f0a11.jpg";
const barolo = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!.label;

type Reply = { ok: boolean; status?: number; body: unknown };

/** Answers the label read, then the save, and records what was sent. */
function stubApi(replies: { read: Reply; save?: Reply }) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      const reply = url === "/api/labels/read" ? replies.read : replies.save;
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      return { ok: reply.ok, status: reply.status ?? (reply.ok ? 200 : 500), json: async () => reply.body };
    }),
  );
  return calls;
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));

afterEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  vi.unstubAllGlobals();
});

describe("confirm screen", () => {
  it("shows the photo while the label is read, then every field filled in and editable", async () => {
    const calls = stubApi({ read: { ok: true, body: { details: barolo } } });
    render(<ConfirmBottle photoId={PHOTO} />);

    expect(screen.getByRole("status")).toHaveTextContent("Reading the label…");
    expect(screen.getByAltText("Label photo")).toHaveAttribute("src", `/api/photos/${PHOTO}`);

    expect(await screen.findByLabelText("Producer")).toHaveValue("Castello Vennaro");
    expect(calls).toEqual([{ url: "/api/labels/read", body: { photoId: PHOTO } }]);
    expect(field("Wine")).toHaveValue("Rocche Alte");
    expect(field("Vintage")).toHaveValue("2016");
    expect(field("Appellation")).toHaveValue("Barolo");
    expect(field("Region")).toHaveValue("Piedmont");
    expect(field("Country")).toHaveValue("Italy");
    expect(field("Grapes")).toHaveValue("Nebbiolo");
    expect(field("Color")).toHaveValue("red");
    expect(field("Style")).toHaveValue("still");
    for (const name of ["Producer", "Wine", "Vintage", "Appellation", "Region", "Country", "Grapes", "Color", "Style"]) {
      expect(field(name)).toBeEnabled();
    }
    expect(screen.getByRole("checkbox", { name: /Non-vintage/ })).not.toBeChecked();
  });

  it("flags the vintage for a double-check, in words", async () => {
    stubApi({ read: { ok: true, body: { details: barolo } } });
    render(<ConfirmBottle photoId={PHOTO} />);

    const flagged = within(await screen.findByTestId("vintage-check"));
    expect(flagged.getByText("Double-check")).toBeInTheDocument();
    expect(flagged.getByLabelText("Vintage")).toHaveAccessibleDescription(/easiest thing to misread/);
    expect(flagged.getByRole("checkbox", { name: /Non-vintage/ })).toBeInTheDocument();
    // Only the vintage sits in the flagged block.
    expect(flagged.queryByLabelText("Producer")).not.toBeInTheDocument();
  });

  it("saves the corrected details and says a new wine was added", async () => {
    const calls = stubApi({
      read: { ok: true, body: { details: barolo } },
      save: { ok: true, status: 201, body: { wineId: 1, bottleId: 1, matched: false, bottlesInCellar: 1 } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);

    fireEvent.change(await screen.findByLabelText("Vintage"), { target: { value: "2018" } });
    fireEvent.change(field("Grapes"), { target: { value: "Nebbiolo, Barbera" } });
    fireEvent.change(field("Color"), { target: { value: "" } });
    submit();

    expect(await screen.findByRole("heading", { name: "Added to the cellar" })).toBeInTheDocument();
    expect(screen.getByText("Castello Vennaro Rocche Alte 2018")).toBeInTheDocument();
    expect(screen.getByText("1 bottle added. A new wine for the list.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change this wine" })).toHaveAttribute("href", "/wines/1/edit");
    expect(screen.getByRole("link", { name: "Add another bottle" })).toHaveAttribute("href", "/add");

    expect(calls[1]).toEqual({
      url: "/api/bottles",
      body: {
        photoId: PHOTO,
        wine: { ...barolo, vintage: 2018, grapes: ["Nebbiolo", "Barbera"], colour: null },
        quantity: 1,
      },
    });
  });

  it("says how many bottles there are now when the wine was already on the list", async () => {
    stubApi({
      read: { ok: true, body: { details: barolo } },
      save: { ok: true, status: 201, body: { wineId: 1, bottleId: 2, matched: true, bottlesInCellar: 2 } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);
    await screen.findByLabelText("Producer");
    submit();

    expect(await screen.findByText("1 bottle added, now 2 in the cellar.")).toBeInTheDocument();
  });

  it("non-vintage switches the year off and saves the wine without one", async () => {
    const calls = stubApi({
      read: { ok: true, body: { details: barolo } },
      save: { ok: true, status: 201, body: { wineId: 1, bottleId: 1, matched: false, bottlesInCellar: 1 } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);

    fireEvent.click(await screen.findByRole("checkbox", { name: /Non-vintage/ }));
    expect(field("Vintage")).toBeDisabled();
    expect(field("Vintage")).toHaveValue("");
    submit();

    expect(await screen.findByText("Castello Vennaro Rocche Alte NV")).toBeInTheDocument();
    expect((calls[1].body as { wine: { vintage: unknown } }).wine.vintage).toBeNull();
  });

  it("starts with non-vintage ticked when the label has no year", async () => {
    stubApi({ read: { ok: true, body: { details: { ...barolo, vintage: null } } } });
    render(<ConfirmBottle photoId={PHOTO} />);
    expect(await screen.findByRole("checkbox", { name: /Non-vintage/ })).toBeChecked();

    // Unticking brings the year back for typing.
    fireEvent.click(screen.getByRole("checkbox", { name: /Non-vintage/ }));
    expect(field("Vintage")).toBeEnabled();
  });

  it.each(["", "20x6", "1492"])("does not save with the vintage %j", async (vintage) => {
    const calls = stubApi({ read: { ok: true, body: { details: barolo } } });
    render(<ConfirmBottle photoId={PHOTO} />);

    fireEvent.change(await screen.findByLabelText("Vintage"), { target: { value: vintage } });
    submit();

    expect(await screen.findByText("Some details need another look.")).toBeInTheDocument();
    expect(field("Vintage")).toHaveAttribute("aria-invalid", "true");
    expect(field("Vintage")).toHaveAccessibleDescription(/year/);
    expect(calls.map((c) => c.url)).toEqual(["/api/labels/read"]);
  });

  it("offers an empty form to type into when the label cannot be read", async () => {
    stubApi({
      read: { ok: false, status: 502, body: { error: "We could not read this label. Type the details in instead." } },
    });
    render(<ConfirmBottle photoId={PHOTO} />);

    expect(await screen.findByText("We could not read this label. Type the details in instead.")).toBeInTheDocument();
    expect(field("Producer")).toHaveValue("");
    expect(field("Vintage")).toHaveValue("");
    expect(screen.getByAltText("Label photo")).toBeInTheDocument();
  });

  it("says why at the top of the screen, above the empty fields, and not down by the button", async () => {
    const words =
      "Label reading is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine. Type the details in instead.";
    stubApi({ read: { ok: false, status: 403, body: { error: words, reason: "sign_in" } } });
    render(<ConfirmBottle photoId={PHOTO} />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(words);
    // Before the photo and every field, in reading order.
    const after = (node: Element) => Boolean(alert.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(screen.getByAltText("Label photo"))).toBe(true);
    expect(after(field("Producer"))).toBe(true);
    expect(after(screen.getByRole("button", { name: "Add to the cellar" }))).toBe(true);
    expect(screen.getAllByText(words)).toHaveLength(1);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    // Nothing was read, so there is nothing to compare with the bottle.
    expect(screen.queryByText(/Change anything that does not match/)).toBeNull();
  });

  it("keeps the reason on the screen while a typed detail is put right", async () => {
    stubApi({ read: { ok: false, status: 502, body: { error: "We could not read this label. Type the details in instead." } } });
    render(<ConfirmBottle photoId={PHOTO} />);
    await screen.findByRole("alert");
    submit();
    expect(screen.getByRole("status")).toHaveTextContent("Some details need another look.");
    expect(screen.getByRole("alert")).toHaveTextContent("We could not read this label.");
  });

  it("does the same when the request itself fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    render(<ConfirmBottle photoId={PHOTO} />);
    expect(await screen.findByText("We could not read this label. Type the details in instead.")).toBeInTheDocument();
  });

  it("keeps what was typed and says so when the save fails", async () => {
    stubApi({
      read: { ok: true, body: { details: barolo } },
      save: {
        ok: false,
        status: 422,
        body: { error: "Some details need another look.", fields: { producer: "Add the producer." } },
      },
    });
    render(<ConfirmBottle photoId={PHOTO} />);
    await screen.findByLabelText("Producer");
    submit();

    expect(await screen.findByText("Add the producer.")).toBeInTheDocument();
    expect(field("Producer")).toHaveValue("Castello Vennaro");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add to the cellar" })).toBeEnabled());
  });

  it("keeps the save button a thumb-sized target", async () => {
    stubApi({ read: { ok: true, body: { details: barolo } } });
    render(<ConfirmBottle photoId={PHOTO} />);
    await screen.findByLabelText("Producer");
    expect(screen.getByRole("button", { name: "Add to the cellar" })).toHaveClass("min-h-14", "w-full");
  });
});
