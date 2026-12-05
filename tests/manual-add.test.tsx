import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ManualAdd } from "@/components/ManualAdd";
import AddPage from "@/app/add/page";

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
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add to the cellar" }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("add a bottle by hand", () => {
  it("is on the Add screen, one tap from the bar at the top", async () => {
    render(await AddPage({ searchParams: Promise.resolve({}) }));
    const link = screen.getByRole("link", { name: "Type one in" });
    expect(link).toHaveAttribute("href", "/add/by-hand");
    expect(link.className).toContain("min-h-12");
  });

  it("starts empty, with one bottle", () => {
    render(<ManualAdd />);
    for (const name of ["Producer", "Wine", "Vintage", "Appellation", "Region", "Country", "Grapes", "Style"]) {
      expect(field(name)).toHaveValue("");
    }
    expect(field("Color")).toHaveValue("");
    expect(field("How many bottles?")).toHaveValue("1");
    expect(screen.getByRole("checkbox", { name: /Non-vintage/ })).not.toBeChecked();
  });

  it("names what is missing and sends nothing", () => {
    const calls = stubApi();
    render(<ManualAdd />);
    submit();

    expect(field("Producer")).toBeInvalid();
    expect(field("Producer")).toHaveAccessibleDescription("Add the producer.");
    expect(field("Wine")).toHaveAccessibleDescription("Add the wine's name.");
    expect(field("Vintage")).toHaveAccessibleDescription(/Add the vintage as a year, or mark the wine non-vintage\./);
    expect(field("How many bottles?")).toBeValid();
    expect(screen.getByRole("status")).toHaveTextContent("Some details need another look.");
    expect(calls).toEqual([]);
  });

  it.each([
    ["", "Say how many bottles."],
    ["0", "Add at least one bottle."],
    ["a few", "Give the number of bottles as a whole number."],
    ["100", "That is a lot of bottles. Keep this to 99 or fewer."],
  ])("refuses %j bottles", (typed, message) => {
    const calls = stubApi();
    render(<ManualAdd />);
    type("Producer", "Quinta do Vale Sereno");
    type("Wine", "Tinto");
    type("Vintage", "2020");
    type("How many bottles?", typed);
    submit();

    expect(field("How many bottles?")).toBeInvalid();
    expect(field("How many bottles?")).toHaveAccessibleDescription(message);
    expect(field("Producer")).toBeValid();
    expect(calls).toEqual([]);
  });

  it.each(["20", "20x1", "1492", "3020"])("refuses the vintage %j", (typed) => {
    const calls = stubApi();
    render(<ManualAdd />);
    type("Producer", "Quinta do Vale Sereno");
    type("Wine", "Tinto");
    type("Vintage", typed);
    submit();
    expect(field("Vintage")).toBeInvalid();
    expect(calls).toEqual([]);
  });

  it("clears the errors once the details are right, and saves what was typed", async () => {
    const calls = stubApi({ ok: true, status: 201, body: { wineId: 7, matched: false, added: 3, bottlesInCellar: 3 } });
    render(<ManualAdd />);
    submit();
    expect(field("Producer")).toBeInvalid();

    type("Producer", " Quinta do Vale Sereno ");
    type("Wine", "Tinto");
    type("Vintage", "2020");
    type("Grapes", "Touriga Nacional, Tinta Roriz");
    type("Country", "Portugal");
    fireEvent.change(field("Color"), { target: { value: "red" } });
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    expect(field("How many bottles?")).toHaveValue("3");
    submit();

    expect(await screen.findByRole("heading", { name: "Added to the cellar" })).toBeInTheDocument();
    expect(calls).toEqual([
      {
        url: "/api/wines",
        method: "POST",
        body: {
          wine: {
            producer: "Quinta do Vale Sereno",
            name: "Tinto",
            vintage: 2020,
            vineyard: null,
            appellation: null,
            subRegion: null,
            region: null,
            country: "Portugal",
            grapes: ["Touriga Nacional", "Tinta Roriz"],
            colour: "red",
            style: null,
          },
          quantity: 3,
        },
      },
    ]);
    expect(screen.getByText("Quinta do Vale Sereno Tinto 2020")).toBeInTheDocument();
    expect(screen.getByText("3 bottles added. A new wine for the list.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change this wine" })).toHaveAttribute("href", "/wines/7/edit");
  });

  it("saves a non-vintage wine without a year", async () => {
    const calls = stubApi({ ok: true, status: 201, body: { wineId: 2, matched: true, added: 1, bottlesInCellar: 4 } });
    render(<ManualAdd />);
    type("Producer", "Maison Clairevoie");
    type("Wine", "Brut Réserve");
    fireEvent.click(screen.getByRole("checkbox", { name: /Non-vintage/ }));
    expect(field("Vintage")).toBeDisabled();
    submit();

    expect(await screen.findByText("Maison Clairevoie Brut Réserve NV")).toBeInTheDocument();
    expect((calls[0].body as { wine: { vintage: unknown } }).wine.vintage).toBeNull();
    expect(screen.getByText("1 bottle added, now 4 in the cellar.")).toBeInTheDocument();
  });

  it("does not step below one bottle", () => {
    render(<ManualAdd />);
    expect(screen.getByRole("button", { name: "One fewer" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    expect(screen.getByRole("button", { name: "One fewer" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "One fewer" }));
    expect(field("How many bottles?")).toHaveValue("1");
  });

  it("shows what the server refused and keeps what was typed", async () => {
    stubApi({
      ok: false,
      status: 422,
      body: { error: "Some details need another look.", fields: { name: "Add the wine's name." }, quantity: "Add at least one bottle." },
    });
    render(<ManualAdd />);
    type("Producer", "Quinta do Vale Sereno");
    type("Wine", "Tinto");
    type("Vintage", "2020");
    submit();

    await waitFor(() => expect(field("Wine")).toHaveAccessibleDescription("Add the wine's name."));
    expect(field("How many bottles?")).toHaveAccessibleDescription("Add at least one bottle.");
    expect(field("Producer")).toHaveValue("Quinta do Vale Sereno");
    expect(screen.getByRole("button", { name: "Add to the cellar" })).toBeEnabled();
  });

  it("says so when the save fails, and can be tried again", async () => {
    stubApi({ ok: false, status: 500, body: null });
    render(<ManualAdd />);
    type("Producer", "Quinta do Vale Sereno");
    type("Wine", "Tinto");
    type("Vintage", "2020");
    submit();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("That did not save. Try again."));
    expect(screen.getByRole("button", { name: "Add to the cellar" })).toBeEnabled();
  });

  it("starts a fresh form for another bottle", async () => {
    stubApi({ ok: true, status: 201, body: { wineId: 7, matched: false, added: 1, bottlesInCellar: 1 } });
    render(<ManualAdd />);
    type("Producer", "Quinta do Vale Sereno");
    type("Wine", "Tinto");
    type("Vintage", "2020");
    submit();
    expect(await screen.findByText("1 bottle added. A new wine for the list.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add another by hand" }));
    expect(field("Producer")).toHaveValue("");
    expect(field("How many bottles?")).toHaveValue("1");
  });
});
