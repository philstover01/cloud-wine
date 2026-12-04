import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type BottleView, Bottles } from "@/components/Bottles";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

type Reply = { ok?: boolean; status?: number; body: unknown };
type Call = { url: string; method: string; body: unknown };

/** Answers each request with the next reply in line. */
function stubApi(...replies: Reply[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const reply = replies.shift();
      if (!reply) throw new Error(`Unexpected request to ${url}`);
      const ok = reply.ok ?? true;
      return { ok, status: reply.status ?? (ok ? 200 : 500), json: async () => reply.body };
    }),
  );
  return calls;
}

const inCellar = (id: number, addedDay = "November 1, 2026"): BottleView => ({
  id,
  inCellar: true,
  addedDay,
  drunkDay: "",
  drunkOn: null,
  rating: null,
  note: null,
});
const drunk = (id: number, changes: Partial<BottleView> = {}): BottleView => ({
  id,
  inCellar: false,
  addedDay: "November 1, 2026",
  drunkDay: "November 20, 2026",
  drunkOn: "2026-11-20",
  rating: null,
  note: null,
  ...changes,
});

const justDrunk = { body: { bottle: { id: 1, wineId: 12, consumedAt: "2026-12-02T19:30:00.000Z", drunkOn: "2026-12-02", rating: null, note: null }, bottlesInCellar: 1 } };
const putBack = { body: { bottle: { id: 1, wineId: 12, inCellar: true }, bottlesInCellar: 2 } };

const show = (bottles: BottleView[] = [inCellar(1), inCellar(2)], undoMs?: number) =>
  render(<Bottles wineId={12} bottles={bottles} today="2026-12-02" undoMs={undoMs} />);
const drink = () => fireEvent.click(screen.getByRole("button", { name: "Opened a bottle" }));
const form = () => screen.getByRole("form", { name: "About this bottle" });
const undo = () => screen.queryByRole("button", { name: "Undo" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.refresh.mockClear();
});

describe("Bottles", () => {
  it("marks a bottle as drunk in one tap and reads the page again", async () => {
    const calls = stubApi(justDrunk);
    show();
    drink();
    expect(await screen.findByText("Marked as opened today.")).toBeInTheDocument();
    expect(calls).toEqual([{ url: "/api/wines/12/consume", method: "POST", body: undefined }]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(undo()).toBeInTheDocument();
    // The day, a rating and a note are offered, not asked for.
    expect(within(form()).getByLabelText("Day it was opened")).toHaveValue("2026-12-02");
    expect(within(form()).getByLabelText("Day it was opened")).toHaveAttribute("max", "2026-12-02");
    expect(within(form()).getByLabelText("Note")).toHaveValue("");
  });

  it("offers nothing to drink when no bottle is in the cellar", () => {
    show([drunk(4)]);
    expect(screen.queryByRole("button", { name: "Opened a bottle" })).toBeNull();
    expect(screen.getByRole("region", { name: "Bottles" })).toHaveTextContent("None in the cellar now. 1 bottle opened.");
  });

  it("undoes within ten seconds", async () => {
    const calls = stubApi(justDrunk, putBack);
    show();
    drink();
    await screen.findByText("Marked as opened today.");
    fireEvent.click(undo()!);
    expect(await screen.findByText("Back in the cellar.")).toBeInTheDocument();
    expect(calls[1]).toEqual({ url: "/api/bottles/1", method: "PATCH", body: { consumed: false } });
    expect(router.refresh).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Marked as opened today.")).toBeNull();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("takes Undo away after ten seconds and keeps the rest", async () => {
    vi.useFakeTimers();
    stubApi(justDrunk);
    show();
    drink();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Marked as opened today.")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_900);
    });
    expect(undo()).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(undo()).toBeNull();
    expect(screen.getByText("Marked as opened today.")).toBeInTheDocument();
    expect(form()).toBeInTheDocument();
  });

  it("saves a changed day, a rating and a note", async () => {
    const calls = stubApi(justDrunk, { body: { bottle: { id: 1, drunkOn: "2026-11-30", rating: 4, note: "Good with the lamb." }, bottlesInCellar: 1 } });
    show();
    drink();
    await screen.findByText("Marked as opened today.");

    fireEvent.change(screen.getByLabelText("Day it was opened"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "4 out of 5" }));
    expect(screen.getByRole("button", { name: "4 out of 5" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Good with the lamb." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(calls[1]).toEqual({
      url: "/api/bottles/1",
      method: "PATCH",
      body: { drunkOn: "2026-11-30", rating: 4, note: "Good with the lamb." },
    });
    expect(screen.queryByRole("form")).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("takes a rating away on a second tap", async () => {
    stubApi(justDrunk);
    show();
    drink();
    await screen.findByText("Marked as opened today.");
    const three = screen.getByRole("button", { name: "3 out of 5" });
    fireEvent.click(three);
    expect(three).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(three);
    expect(three).toHaveAttribute("aria-pressed", "false");
  });

  it("can be left without a rating or a note", async () => {
    const calls = stubApi(justDrunk);
    show();
    drink();
    await screen.findByText("Marked as opened today.");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("form")).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("shows what needs another look and keeps what was typed", async () => {
    stubApi(justDrunk, { ok: false, status: 422, body: { error: "Some details need another look.", fields: { drunkOn: "That day has not come yet." } } });
    show();
    drink();
    await screen.findByText("Marked as opened today.");
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Kept." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("That day has not come yet.")).toBeInTheDocument();
    expect(screen.getByText("Some details need another look.")).toBeInTheDocument();
    expect(screen.getByLabelText("Day it was opened")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Note")).toHaveValue("Kept.");
  });

  it("says so when the tap did not go through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    show();
    drink();
    expect(await screen.findByText("That did not save. Try again.")).toBeInTheDocument();
    expect(screen.queryByRole("form")).toBeNull();
    expect(router.refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Opened a bottle" })).toBeEnabled());
  });

  it("shows the server's reason when no bottle is left after all", async () => {
    stubApi({ ok: false, status: 409, body: { error: "There are no bottles of this wine in the cellar." } });
    show();
    drink();
    expect(await screen.findByText("There are no bottles of this wine in the cellar.")).toBeInTheDocument();
  });

  it("changes a bottle from the list of those drunk", async () => {
    const calls = stubApi({ body: { bottle: { id: 4, drunkOn: "2026-11-20", rating: 5, note: "Lovely." }, bottlesInCellar: 1 } });
    show([inCellar(1), drunk(4, { rating: 3, note: "Lovely." })]);
    fireEvent.click(screen.getByRole("button", { name: "Change the bottle opened November 20, 2026" }));

    expect(screen.getByLabelText("Day it was opened")).toHaveValue("2026-11-20");
    expect(screen.getByRole("button", { name: "3 out of 5" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Note")).toHaveValue("Lovely.");
    expect(undo()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "5 out of 5" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Saved.");
    expect(calls).toEqual([{ url: "/api/bottles/4", method: "PATCH", body: { drunkOn: "2026-11-20", rating: 5, note: "Lovely." } }]);
  });

  it("puts a bottle back from the list of those drunk", async () => {
    const calls = stubApi({ body: { bottle: { id: 4, wineId: 12, inCellar: true }, bottlesInCellar: 2 } });
    show([inCellar(1), drunk(4)]);
    fireEvent.click(screen.getByRole("button", { name: "Change the bottle opened November 20, 2026" }));
    fireEvent.click(screen.getByRole("button", { name: "Put it back in the cellar" }));
    expect(await screen.findByText("Back in the cellar.")).toBeInTheDocument();
    expect(calls).toEqual([{ url: "/api/bottles/4", method: "PATCH", body: { consumed: false } }]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("counts the bottles in the cellar and drunk", () => {
    show([inCellar(1), inCellar(2), inCellar(3, "November 15, 2026"), drunk(4, { rating: 4 })]);
    const card = screen.getByRole("region", { name: "Bottles" });
    expect(card).toHaveTextContent("3 bottles in the cellar. 1 bottle opened.");
    const lines = within(within(card).getByRole("list", { name: "In the cellar" })).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual(["2 added November 1, 2026", "1 added November 15, 2026"]);
    expect(within(card).getByRole("list", { name: "Opened" })).toHaveTextContent("4 out of 5");
  });
});
