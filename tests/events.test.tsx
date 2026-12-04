import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import EditEventPage from "@/app/events/[id]/edit/page";
import EventPage from "@/app/events/[id]/page";
import EventsPage from "@/app/events/page";
import { EventForm } from "@/components/EventForm";
import { Log } from "@/components/Log";
import { addBottle, closeDb, createWine, getDb } from "@/lib/db";
import type { EventChoices, EventView } from "@/lib/events/events";
import { saveEvent } from "@/lib/events/events";
import { bottle as logBottle } from "./log/sample";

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

afterEach(() => {
  vi.unstubAllGlobals();
  router.push.mockClear();
  router.refresh.mockClear();
});

// Original sample data; not real producers.
const CHOICES: EventChoices = {
  drunk: [
    { bottleId: 7, wineId: 2, wine: "Tarn Hollow Old Vine Grenache 2014", drunkDay: "November 20, 2026", rating: 4 },
    { bottleId: 8, wineId: 3, wine: "Cave Lumière Brut NV", drunkDay: "November 12, 2026", rating: null },
  ],
  cellar: [
    { wineId: 4, wine: "Clos des Alouettes Sancerre 2022", bottles: 2 },
    { wineId: 5, wine: "Mas de la Garrigue Rouge 2021", bottles: 1 },
  ],
};
const EVENT: EventView = {
  id: 3,
  name: "Sunday dinner",
  date: "2026-11-29",
  day: "November 29, 2026",
  note: "Six of us.",
  bottles: [{ bottleId: 11, wineId: 6, wine: "Hollow Oak Cellars Estate Syrah 2021", drunkDay: "November 29, 2026", rating: null }],
};

const showNew = (choices = CHOICES) => render(<EventForm choices={choices} today="2026-12-02" />);
const showEdit = () => render(<EventForm event={EVENT} choices={CHOICES} today="2026-12-02" />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (wineId: number) => fireEvent.change(screen.getByRole("combobox", { name: "Add a wine from the cellar" }), { target: { value: String(wineId) } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("event form: a new event", () => {
  it("starts on today with nothing ticked", () => {
    showNew();
    expect(screen.getByLabelText("Day")).toHaveValue("2026-12-02");
    expect(screen.getByLabelText("Day")).toHaveAttribute("max", "2026-12-02");
    expect(screen.getByLabelText("Name")).toHaveValue("");
    for (const box of screen.getAllByRole("checkbox")) expect(box).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Delete this event" })).not.toBeInTheDocument();
  });

  it("saves the name, the day, a note and the bottles, then opens the event", async () => {
    const calls = stubApi({ status: 201, body: { event: { id: 9 } } });
    showNew();
    type("Name", "Birthday");
    type("Day", "2026-12-01");
    type("Note", "Eight of us.");
    fireEvent.click(screen.getByRole("checkbox", { name: /Old Vine Grenache/ }));
    pick(4);
    press("One more of Clos des Alouettes Sancerre 2022");
    press("Save the event");

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/9"));
    expect(calls).toEqual([
      {
        url: "/api/events",
        method: "POST",
        body: { name: "Birthday", date: "2026-12-01", note: "Eight of us.", bottleIds: [7], open: [{ wineId: 4, bottles: 2 }] },
      },
    ]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("offers no more of a wine than the cellar holds, and takes a wine away at none", () => {
    showNew();
    pick(4);
    expect(screen.getByLabelText("1 bottle of Clos des Alouettes Sancerre 2022")).toHaveTextContent("1");
    press("One more of Clos des Alouettes Sancerre 2022");
    expect(screen.getByRole("button", { name: "One more of Clos des Alouettes Sancerre 2022" })).toBeDisabled();
    // A picked wine leaves the list of wines to add.
    expect(within(screen.getByRole("combobox", { name: "Add a wine from the cellar" })).queryByRole("option", { name: /Sancerre/ })).not.toBeInTheDocument();

    press("One fewer of Clos des Alouettes Sancerre 2022");
    press("One fewer of Clos des Alouettes Sancerre 2022");
    expect(screen.queryByRole("button", { name: /One more of/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("combobox", { name: "Add a wine from the cellar" })).getByRole("option", { name: "Clos des Alouettes Sancerre 2022 (2)" })).toBeInTheDocument();
  });

  it("asks for a name before sending anything", () => {
    const calls = stubApi();
    showNew();
    press("Save the event");
    expect(screen.getByText("Give the event a name.")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Some details need another look.");
    expect(calls).toEqual([]);

    // Typing a name takes the complaint away.
    type("Name", "Birthday");
    expect(screen.queryByText("Give the event a name.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByText("Some details need another look.")).not.toBeInTheDocument();
  });

  it("shows what the server says when the bottles cannot be had", async () => {
    stubApi({ ok: false, status: 409, body: { error: "There is only 1 bottle of Mas de la Garrigue Rouge 2021 in the cellar." } });
    showNew();
    type("Name", "Birthday");
    pick(5);
    press("Save the event");
    expect(await screen.findByText("There is only 1 bottle of Mas de la Garrigue Rouge 2021 in the cellar.")).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("says so when it did not save", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    showNew();
    type("Name", "Birthday");
    press("Save the event");
    expect(await screen.findByText("That did not save. Try again.")).toBeInTheDocument();
  });

  it("says when the cellar is empty and leaves out what there is none of", () => {
    showNew({ drunk: [], cellar: [] });
    expect(screen.getByText("There is nothing in the cellar now.")).toBeInTheDocument();
    expect(screen.queryByText("Already marked as drunk")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});

describe("event form: changing an event", () => {
  it("starts from the event, with its bottles ticked", () => {
    showEdit();
    expect(screen.getByLabelText("Name")).toHaveValue("Sunday dinner");
    expect(screen.getByLabelText("Day")).toHaveValue("2026-11-29");
    expect(screen.getByLabelText("Note")).toHaveValue("Six of us.");
    expect(screen.getByRole("checkbox", { name: "Hollow Oak Cellars Estate Syrah 2021" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Old Vine Grenache/ })).not.toBeChecked();
  });

  it("sends the whole event: a bottle unticked leaves, a bottle ticked joins", async () => {
    const calls = stubApi({ body: { event: { id: 3 } } });
    showEdit();
    type("Name", "Sunday roast");
    fireEvent.click(screen.getByRole("checkbox", { name: "Hollow Oak Cellars Estate Syrah 2021" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Cave Lumière Brut NV/ }));
    press("Save the changes");

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/3"));
    expect(calls).toEqual([
      { url: "/api/events/3", method: "PUT", body: { name: "Sunday roast", date: "2026-11-29", note: "Six of us.", bottleIds: [8], open: [] } },
    ]);
  });

  it("deletes only after being asked twice, then goes back to the list", async () => {
    const calls = stubApi({ body: { deleted: true } });
    showEdit();
    press("Delete this event");
    expect(screen.getByText("Delete this event? Its bottles stay marked as opened.")).toBeInTheDocument();
    expect(calls).toEqual([]);

    press("Keep it");
    expect(screen.queryByRole("button", { name: "Yes, delete it" })).not.toBeInTheDocument();

    press("Delete this event");
    press("Yes, delete it");
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events"));
    expect(calls).toEqual([{ url: "/api/events/3", method: "DELETE", body: undefined }]);
  });
});

describe("events in the log", () => {
  it("names the event on a bottle opened at one, and finds it by that name", () => {
    render(
      <Log
        bottles={[
          logBottle({ bottleId: 1, producer: "Tarn Hollow", inCellar: false, consumedAt: "2026-11-20T20:00:00.000Z", drunkDay: "November 20, 2026", event: { id: 3, name: "Harvest supper" } }),
          logBottle({ bottleId: 2, producer: "Cave Lumière", inCellar: false, consumedAt: "2026-11-12T20:00:00.000Z", drunkDay: "November 12, 2026" }),
        ]}
      />,
    );
    const rows = () => within(screen.getByRole("region", { name: "Every bottle" })).getAllByRole("listitem");
    expect(rows()).toHaveLength(2);
    const row = (producer: string) => rows().find((item) => item.textContent?.includes(producer))!;
    expect(row("Tarn Hollow")).toHaveTextContent("At Harvest supper");
    expect(row("Cave Lumière")).not.toHaveTextContent("At ");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "harvest" } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("Tarn Hollow");
  });
});

describe("event screens", () => {
  function withData<T>(work: () => T | Promise<T>) {
    return async () => {
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-event-screens-"));
      const previous = process.env.DATA_DIR;
      process.env.DATA_DIR = dataDir;
      try {
        await work();
      } finally {
        closeDb();
        if (previous === undefined) delete process.env.DATA_DIR;
        else process.env.DATA_DIR = previous;
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    };
  }
  function dinner() {
    const db = getDb();
    const wine = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021 });
    addBottle(db, { wineId: wine.id });
    addBottle(db, { wineId: wine.id });
    const saved = saveEvent(db, { name: "Sunday dinner", date: "2026-11-29", note: "Six of us.", bottleIds: [], open: [{ wineId: wine.id, bottles: 2 }] });
    if (!saved.ok) throw new Error("did not save");
    return { wineId: wine.id, eventId: saved.event.id };
  }
  const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });

  it(
    "lists nothing yet, with the way to save an event",
    withData(() => {
      render(EventsPage());
      expect(screen.getByRole("heading", { level: 1, name: "Events" })).toBeInTheDocument();
      expect(screen.getByText(/No events yet/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Save an event" })).toHaveAttribute("href", "/events/new");
    }),
  );

  it(
    "lists events, each opening its own screen",
    withData(() => {
      const { eventId } = dinner();
      render(EventsPage());
      const link = screen.getByRole("link", { name: /Sunday dinner/ });
      expect(link).toHaveAttribute("href", `/events/${eventId}`);
      expect(link).toHaveTextContent("November 29, 2026 · 2 bottles");
    }),
  );

  it(
    "shows an event with its day, its note and the wines opened, each opening its wine",
    withData(async () => {
      const { wineId, eventId } = dinner();
      render(await EventPage(params(eventId)));
      expect(screen.getByRole("heading", { level: 1, name: "Sunday dinner" })).toBeInTheDocument();
      expect(screen.getByText("November 29, 2026")).toBeInTheDocument();
      expect(screen.getByText("Six of us.")).toBeInTheDocument();
      const opened = screen.getByRole("region", { name: "Bottles opened" });
      const wines = within(opened).getAllByRole("link", { name: "Hollow Oak Cellars Estate Syrah 2021" });
      expect(wines).toHaveLength(2);
      expect(wines[0]).toHaveAttribute("href", `/wines/${wineId}`);
      expect(screen.getByRole("link", { name: "Change this event" })).toHaveAttribute("href", `/events/${eventId}/edit`);
    }),
  );

  it(
    "says when an event is not there, on its screen and on the one that changes it",
    withData(async () => {
      for (const id of ["41", "abc"]) {
        const shown = render(await EventPage(params(id)));
        expect(screen.getByRole("heading", { level: 1, name: "That event is not on the list" })).toBeInTheDocument();
        shown.unmount();
      }
      render(await EditEventPage(params(41)));
      expect(screen.getByRole("heading", { level: 1, name: "That event is not on the list" })).toBeInTheDocument();
      expect(screen.queryByRole("form")).not.toBeInTheDocument();
    }),
  );

  it(
    "opens an event for changing with its details filled in",
    withData(async () => {
      const { eventId } = dinner();
      render(await EditEventPage(params(eventId)));
      expect(screen.getByRole("form", { name: "Change this event" })).toBeInTheDocument();
      expect(screen.getByLabelText("Name")).toHaveValue("Sunday dinner");
      expect(screen.getAllByRole("checkbox", { name: "Hollow Oak Cellars Estate Syrah 2021" })).toHaveLength(2);
    }),
  );
});
