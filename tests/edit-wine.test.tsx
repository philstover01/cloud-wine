import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditWine } from "@/components/EditWine";
import type { WineDetails } from "@/lib/ai/types";

// An original sample wine; not a real producer.
const pinot: WineDetails = {
  producer: "Harrow Ridge Cellars",
  name: "Fog Line Pinot Noir",
  vintage: 2021,
  appellation: "Sta. Rita Hills",
  region: "Santa Barbara County",
  country: "United States",
  grapes: ["Pinot Noir"],
  colour: "red",
  style: "still",
};

type Reply = { ok: boolean; status?: number; body: unknown };

function stubApi(reply?: Reply) {
  const calls: { url: string; method?: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      return { ok: reply.ok, status: reply.status ?? (reply.ok ? 200 : 500), json: async () => reply.body };
    }),
  );
  return calls;
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const renderEdit = (bottles = 3) => render(<EditWine wineId={12} wine={pinot} bottlesInCellar={bottles} />);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("change a wine", () => {
  it("shows every field filled in and editable, with the bottle count", () => {
    renderEdit();
    expect(field("Producer")).toHaveValue("Harrow Ridge Cellars");
    expect(field("Wine")).toHaveValue("Fog Line Pinot Noir");
    expect(field("Vintage")).toHaveValue("2021");
    expect(field("Appellation")).toHaveValue("Sta. Rita Hills");
    expect(field("Region")).toHaveValue("Santa Barbara County");
    expect(field("Country")).toHaveValue("United States");
    expect(field("Grapes")).toHaveValue("Pinot Noir");
    expect(field("Color")).toHaveValue("red");
    expect(field("Style")).toHaveValue("still");
    expect(field("Bottles in the cellar")).toHaveValue("3");
    for (const name of ["Producer", "Wine", "Vintage", "Appellation", "Region", "Country", "Grapes", "Color", "Style"]) {
      expect(field(name)).toBeEnabled();
    }
  });

  it("links to the wine's drinking window", () => {
    renderEdit();
    expect(screen.getByRole("link", { name: "Drinking window" })).toHaveAttribute("href", "/wines/12/window");
  });

  it("names what is wrong and sends nothing", () => {
    const calls = stubApi();
    renderEdit();
    type("Producer", "  ");
    type("Vintage", "21");
    type("Bottles in the cellar", "three");
    submit();

    expect(field("Producer")).toHaveAccessibleDescription("Add the producer.");
    expect(field("Vintage")).toBeInvalid();
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription(/Give the number of bottles as a whole number\./);
    expect(field("Wine")).toBeValid();
    expect(screen.getByRole("status")).toHaveTextContent("Some details need another look.");
    expect(calls).toEqual([]);
  });

  it.each([
    ["", /Say how many bottles\./],
    ["1000", /Keep this to 999 or fewer\./],
    ["2.5", /whole number/],
  ])("refuses a count of %j", (typed, message) => {
    const calls = stubApi();
    renderEdit();
    type("Bottles in the cellar", typed);
    submit();
    expect(field("Bottles in the cellar")).toBeInvalid();
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription(message);
    expect(calls).toEqual([]);
  });

  it("saves the changed details and count, and shows what was stored", async () => {
    const stored = { ...pinot, vintage: 2020, grapes: ["Pinot Noir", "Chardonnay"], style: null, subRegion: null, vineyard: null };
    const calls = stubApi({ ok: true, body: { wine: { id: 12, ...stored }, bottlesInCellar: 5 } });
    renderEdit();
    type("Vintage", "2020");
    type("Grapes", "Pinot Noir; Chardonnay, pinot noir");
    type("Style", "  ");
    type("Bottles in the cellar", "5");
    submit();

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect(calls).toEqual([
      { url: "/api/wines/12", method: "PATCH", body: { wine: stored, bottlesInCellar: 5 } },
    ]);
    expect(field("Grapes")).toHaveValue("Pinot Noir, Chardonnay");
    expect(field("Style")).toHaveValue("");
    expect(field("Bottles in the cellar")).toHaveValue("5");

    // The "Saved." notice goes as soon as something changes again.
    type("Region", "Central Coast");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("can make a wine non-vintage", async () => {
    const calls = stubApi({ ok: true, body: { wine: { id: 12, ...pinot, vintage: null }, bottlesInCellar: 3 } });
    renderEdit();
    fireEvent.click(screen.getByRole("checkbox", { name: /Non-vintage/ }));
    submit();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect((calls[0].body as { wine: WineDetails }).wine.vintage).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Non-vintage/ })).toBeChecked();
  });

  it("says, before saving, that lowering the count is not the same as drinking", () => {
    renderEdit(3);
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription("For fixing a miscount.");

    fireEvent.click(screen.getByRole("button", { name: "One fewer" }));
    expect(field("Bottles in the cellar")).toHaveValue("2");
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription(
      "Saving takes 1 bottle off the list without logging it as opened.",
    );

    type("Bottles in the cellar", "0");
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription(
      "Saving takes 3 bottles off the list without logging them as opened.",
    );
    expect(screen.getByRole("button", { name: "One fewer" })).toBeDisabled();

    type("Bottles in the cellar", "4");
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription("For fixing a miscount.");
  });

  it("explains when the change would make two of the same wine", async () => {
    const message =
      "Harrow Ridge Cellars Fog Line Pinot Noir 2020 is already on the list as its own wine. Change the producer, the name or the vintage.";
    stubApi({ ok: false, status: 409, body: { error: message, duplicateOf: 4 } });
    renderEdit();
    type("Vintage", "2020");
    submit();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(message));
    expect(field("Vintage")).toHaveValue("2020");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("shows what the server refused", async () => {
    stubApi({
      ok: false,
      status: 422,
      body: { error: "Some details need another look.", fields: { producer: "Add the producer." }, quantity: "This cannot be less than 0." },
    });
    renderEdit();
    submit();
    await waitFor(() => expect(field("Producer")).toHaveAccessibleDescription("Add the producer."));
    expect(field("Bottles in the cellar")).toHaveAccessibleDescription(/This cannot be less than 0\./);
  });

  it("says so when the save fails", async () => {
    stubApi({ ok: false, status: 500, body: null });
    renderEdit();
    submit();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("That did not save. Try again."));
  });
});
