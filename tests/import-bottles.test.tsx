import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportBottles } from "@/components/ImportBottles";

type Sent = { text: string; save: boolean; addToListed: boolean };

const report = {
  source: "cellartracker",
  columns: [
    { field: "vintage", heading: "Vintage" },
    { field: "name", heading: "Wine" },
    { field: "producer", heading: "Producer" },
  ],
  wines: [
    { label: "Castello Vennaro Rocche Alte 2019", quantity: 6, rows: [2], listed: null },
    { label: "Casa Aldaba Tinto 2020", quantity: 1, rows: [3], listed: null },
    { label: "Hollow Creek Estate Pinot Noir 2021", quantity: 2, rows: [4], listed: { wineId: 7, bottlesInCellar: 1 } },
  ],
  skipped: [{ row: 5, label: "Casa Aldaba Blanco 20l2", reason: "The vintage is not a year." }],
};

function stubApi(reply: (sent: Sent) => { ok: boolean; body: unknown }) {
  const calls: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("/api/import");
      const sent = JSON.parse(String(init?.body)) as Sent;
      calls.push(sent);
      const { ok, body } = reply(sent);
      return { ok, status: ok ? 200 : 422, json: async () => body };
    }),
  );
  return calls;
}

const csv = "Producer,Wine,Vintage\nCastello Vennaro,Rocche Alte,2019\n";
function choose(text = csv) {
  const file = new File([text], "my-cellar.csv", { type: "text/csv" });
  // jsdom's File has no arrayBuffer in some versions; give it one.
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(text).buffer });
  fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [file] } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bring in a cellar", () => {
  it("starts with a file to choose and nothing to add", () => {
    render(<ImportBottles />);
    expect(screen.getByRole("heading", { name: "Bring in a cellar" })).toBeInTheDocument();
    expect(screen.getByLabelText("CSV file")).toHaveAttribute("type", "file");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows what the file holds before anything is saved", async () => {
    const calls = stubApi(() => ({ ok: true, body: report }));
    render(<ImportBottles />);
    choose();

    expect(await screen.findByRole("heading", { name: "In my-cellar.csv" })).toBeInTheDocument();
    expect(calls).toEqual([{ text: csv, save: false, addToListed: false }]);
    expect(screen.getByText(/3 wines, 9 bottles\./)).toBeInTheDocument();
    expect(screen.getByText("Read as a CellarTracker export.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "New to your list: 2 wines, 7 bottles" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Already on your list: 1 wine" })).toBeInTheDocument();
    expect(screen.getByText("2 bottles in the file, 1 in your cellar")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Left out: 1 row" })).toBeInTheDocument();
    expect(screen.getByText("The vintage is not a year.")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Add 7 bottles to the cellar" });
    expect(button.className).toContain("min-h-14");
  });

  it("adds the new wines, leaving the ones already listed", async () => {
    const calls = stubApi((sent) => ({
      ok: true,
      body: sent.save ? { ...report, saved: { newWines: 2, bottles: 7, leftAlone: 1 } } : report,
    }));
    render(<ImportBottles />);
    choose();
    fireEvent.click(await screen.findByRole("button", { name: "Add 7 bottles to the cellar" }));

    expect(await screen.findByRole("heading", { name: "Added to the cellar" })).toBeInTheDocument();
    expect(calls[1]).toEqual({ text: csv, save: true, addToListed: false });
    expect(screen.getByText("7 bottles added, 2 wines new to the list.")).toBeInTheDocument();
    expect(screen.getByText("1 wine already on your list left as they were.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the cellar" })).toHaveAttribute("href", "/");
  });

  it("adds the bottles of listed wines as well when the box is ticked", async () => {
    const calls = stubApi((sent) => ({
      ok: true,
      body: sent.save ? { ...report, saved: { newWines: 2, bottles: 9, leftAlone: 0 } } : report,
    }));
    render(<ImportBottles />);
    choose();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Add their 2 bottles as well" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 9 bottles to the cellar" }));
    await screen.findByRole("heading", { name: "Added to the cellar" });
    expect(calls[1].addToListed).toBe(true);
  });

  it("has nothing to add when every wine is already on the list", async () => {
    stubApi(() => ({ ok: true, body: { ...report, wines: [report.wines[2]], skipped: [] } }));
    render(<ImportBottles />);
    choose();
    expect(await screen.findByText("There is nothing new to add from this file.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says why a file cannot be read and saves nothing", async () => {
    const calls = stubApi(() => ({ ok: false, body: { error: "There is no column for the producer in this file." } }));
    render(<ImportBottles />);
    choose("Wine,Vintage\nTinto,2020\n");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("There is no column for the producer in this file."));
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
