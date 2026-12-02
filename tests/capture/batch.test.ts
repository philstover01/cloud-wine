// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { saveConfirmedBottle, saveConfirmedBottles } from "@/lib/cellar/confirm";
import { listBottles, listPhotos, listWines } from "@/lib/db";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const label = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!.label;
const barolo = label("vennaro-barolo-2016");
const gevrey = label("trois-merles-gevrey-2019");
const fizz = STUB_FIXTURES.find((f) => f.label.vintage === null)!.label;

/** Five photographs: the Barolo twice, and three other wines. */
const five = () => [
  { wine: barolo, photoPath: "photos/2026/1.jpg" },
  { wine: gevrey, photoPath: "photos/2026/2.jpg" },
  // Read a little differently the second time: still the same wine.
  { wine: { ...barolo, producer: "CASTELLO VENNARO", name: "Rocche-Alte" }, photoPath: "photos/2026/3.jpg" },
  { wine: fizz, photoPath: "photos/2026/4.jpg" },
  { wine: STUB_FIXTURES[2].label, photoPath: "photos/2026/5.jpg" },
];

const counts = () =>
  Object.fromEntries(
    listWines(temp.db).map((wine) => [wine.producer, listBottles(temp.db, { wineId: wine.id, status: "in_cellar" }).length]),
  );

describe("saving a batch of confirmed labels", () => {
  it("a batch of five gives the right wines and bottle counts", () => {
    const saved = saveConfirmedBottles(temp.db, five(), tickingClock());

    expect(saved).toHaveLength(5);
    expect(counts()).toEqual({
      [barolo.producer]: 2,
      [gevrey.producer]: 1,
      [fizz.producer]: 1,
      [STUB_FIXTURES[2].label.producer]: 1,
    });
    expect(listBottles(temp.db)).toHaveLength(5);

    // The second Barolo is a bottle of the first one's wine, spelled as first saved.
    expect(saved[2].wine.id).toBe(saved[0].wine.id);
    expect(saved[2].wine.producer).toBe("Castello Vennaro");
    expect(saved.map((one) => one.matched)).toEqual([false, false, true, false, false]);
    // Counts are as they stand once the whole batch is in.
    expect(saved.map((one) => one.bottlesInCellar)).toEqual([2, 1, 2, 1, 1]);
    // Each bottle keeps its own photo.
    expect(saved.map((one) => listPhotos(temp.db, one.bottle.id).map((p) => p.path))).toEqual(
      five().map((one) => [one.photoPath]),
    );
  });

  it("adds to a wine that was already on the list", () => {
    saveConfirmedBottle(temp.db, { wine: barolo, photoPath: "photos/2026/0.jpg" });
    const saved = saveConfirmedBottles(temp.db, five());

    expect(listWines(temp.db)).toHaveLength(4);
    expect(counts()[barolo.producer]).toBe(3);
    expect(saved[0].matched).toBe(true);
  });

  it("keeps a vintage and a non-vintage, or two vintages, apart", () => {
    saveConfirmedBottles(temp.db, [
      { wine: barolo, photoPath: "photos/2026/1.jpg" },
      { wine: { ...barolo, vintage: 2017 }, photoPath: "photos/2026/2.jpg" },
      { wine: { ...barolo, vintage: null }, photoPath: "photos/2026/3.jpg" },
    ]);
    expect(listWines(temp.db)).toHaveLength(3);
  });

  it("saves nothing when one of the batch fails", () => {
    const broken = five();
    // A photo can belong to one bottle only; a wine with no producer cannot be stored.
    broken[4] = { wine: { ...barolo, producer: null as unknown as string }, photoPath: "photos/2026/5.jpg" };

    expect(() => saveConfirmedBottles(temp.db, broken)).toThrow();
    expect(listWines(temp.db)).toHaveLength(0);
    expect(listBottles(temp.db)).toHaveLength(0);
  });

  it("sending the batch again adds nothing", () => {
    saveConfirmedBottles(temp.db, five());
    const again = saveConfirmedBottles(temp.db, five());

    expect(again.every((one) => one.alreadySaved)).toBe(true);
    expect(listBottles(temp.db)).toHaveLength(5);
    expect(listWines(temp.db)).toHaveLength(4);
  });
});
