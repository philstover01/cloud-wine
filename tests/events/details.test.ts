import { describe, expect, it } from "vitest";
import { MAX_NOTE_LENGTH } from "@/lib/cellar/consumed-details";
import { MAX_EVENT_BOTTLES, MAX_EVENT_NAME_LENGTH, parseEventDetails } from "@/lib/events/details";

const TODAY = new Date(2026, 11, 2, 19, 30);
const parse = (input: unknown) => parseEventDetails(input, TODAY);
const errorsOf = (input: unknown) => {
  const parsed = parse(input);
  return parsed.ok ? {} : parsed.errors;
};

describe("parseEventDetails", () => {
  it("reads a name and a day, and tidies them", () => {
    expect(parse({ name: "  Sunday dinner ", date: "2026-11-29" })).toEqual({
      ok: true,
      details: { name: "Sunday dinner", date: "2026-11-29", note: null, bottleIds: [], open: [] },
    });
  });

  it("reads a note and the bottles, dropping repeats and adding up one wine named twice", () => {
    const parsed = parse({
      name: "Birthday",
      date: "2026-12-02",
      note: " Eight of us. ",
      bottleIds: [4, 9, 4],
      open: [{ wineId: 3, bottles: 2 }, { wineId: 3, bottles: 1 }, { wineId: 5, bottles: 1 }],
    });
    expect(parsed).toEqual({
      ok: true,
      details: { name: "Birthday", date: "2026-12-02", note: "Eight of us.", bottleIds: [4, 9], open: [{ wineId: 3, bottles: 3 }, { wineId: 5, bottles: 1 }] },
    });
  });

  it("treats an empty note as none", () => {
    const parsed = parse({ name: "Birthday", date: "2026-12-02", note: "   " });
    expect(parsed.ok && parsed.details.note).toBeNull();
  });

  it("needs a name and a real day", () => {
    expect(errorsOf({})).toEqual({ name: "Give the event a name.", date: "Give the day of the event." });
    expect(errorsOf({ name: "  ", date: "2026-02-31" })).toEqual({ name: "Give the event a name.", date: "Give the day of the event." });
    expect(errorsOf({ name: "x".repeat(MAX_EVENT_NAME_LENGTH + 1), date: "2026-12-01" }).name).toMatch(/100 characters/);
  });

  it("allows tomorrow (a phone ahead of the server) but nothing later, and nothing before 1900", () => {
    expect(parse({ name: "Dinner", date: "2026-12-03" }).ok).toBe(true);
    expect(errorsOf({ name: "Dinner", date: "2026-12-04" })).toEqual({ date: "That day has not come yet." });
    expect(errorsOf({ name: "Dinner", date: "1899-12-31" })).toEqual({ date: "Keep this to 1900 or later." });
  });

  it("refuses a note that is not text or is too long", () => {
    expect(errorsOf({ name: "Dinner", date: "2026-12-01", note: 4 })).toEqual({ note: "Write the note as text." });
    expect(errorsOf({ name: "Dinner", date: "2026-12-01", note: "x".repeat(MAX_NOTE_LENGTH + 1) }).note).toMatch(/2000 characters/);
  });

  it.each([
    { bottleIds: "4" },
    { bottleIds: [0] },
    { bottleIds: [1.5] },
    { bottleIds: ["4"] },
    { open: [{ wineId: 3 }] },
    { open: [{ wineId: 3, bottles: 0 }] },
    { open: [{ wineId: -1, bottles: 1 }] },
    { open: [null] },
    { open: "3" },
  ])("refuses bottles it cannot read: %j", (bottles) => {
    expect(errorsOf({ name: "Dinner", date: "2026-12-01", ...bottles })).toEqual({ bottles: "Say which bottles were opened." });
  });

  it("keeps an event to a sensible number of bottles", () => {
    expect(parse({ name: "Dinner", date: "2026-12-01", open: [{ wineId: 1, bottles: MAX_EVENT_BOTTLES }] }).ok).toBe(true);
    expect(errorsOf({ name: "Dinner", date: "2026-12-01", bottleIds: [7], open: [{ wineId: 1, bottles: MAX_EVENT_BOTTLES }] }).bottles).toMatch(/200 bottles/);
  });

  it("refuses anything that is not an object", () => {
    for (const input of [null, "dinner", [], 3]) expect(parse(input)).toEqual({ ok: false, errors: {} });
  });
});
