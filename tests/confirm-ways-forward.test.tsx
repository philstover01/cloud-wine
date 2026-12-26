import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ConfirmBottle } from "@/components/ConfirmBottle";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";

const PHOTO = "2026/3f0c1a52-8f6d-4c0e-9a55-2f7f4f1f0a11.jpg";
const RETAKEN = "2026/9b1d7c3e-2a4f-4e6b-8c1d-5e7f9a0b1c2d.jpg";
const barolo = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!.label;

type Reply = { ok: boolean; body?: unknown } | "offline";
type Call = { method: string; url: string; body: unknown };

/** Answers each request by "METHOD /address" and records what was sent, in order. */
function stubApi(replies: Record<string, Reply | (() => Promise<Reply>)>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // Read in the background when the screen opens: no bottle here is waiting for a place.
      if (url === "/api/cabinet/unplaced") return { ok: true, status: 200, json: async () => ({ hasRacks: false, wines: [] }) };
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body });
      const found = replies[`${method} ${url}`];
      if (!found) throw new Error(`Unexpected request: ${method} ${url}`);
      const reply = typeof found === "function" ? await found() : found;
      if (reply === "offline") throw new TypeError("Failed to fetch");
      return { ok: reply.ok, status: reply.ok ? 200 : 500, json: async () => reply.body ?? null };
    }),
  );
  return calls;
}

const read: Reply = { ok: true, body: { details: barolo } };
const sent = (calls: Call[]) => calls.map((call) => `${call.method} ${call.url}`);
const shot = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG_0002.jpg", { type: "image/jpeg" });
const shrunk = new Blob(["smaller"], { type: "image/jpeg" });
const prepare = vi.fn(async () => shrunk);
const retakeInput = () => screen.getByLabelText("Retake photo") as HTMLInputElement;
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });
const addButton = () => screen.getByRole("button", { name: "Add to the cellar" });

afterEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  prepare.mockClear();
  vi.unstubAllGlobals();
});

describe("confirm screen: other ways forward", () => {
  it("offers Retake photo and Cancel under the main button, quieter and still thumb-sized", async () => {
    stubApi({ "POST /api/labels/read": read });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    await screen.findByLabelText("Producer");

    const add = addButton();
    const retake = screen.getByText("Retake photo");
    const cancel = cancelButton();

    // The main action keeps its size and colour; the other two are outlined and never taller.
    expect(add).toHaveClass("min-h-14", "w-full", "bg-burgundy");
    for (const second of [retake, cancel]) {
      expect(second).toHaveClass("min-h-12", "flex-1", "bg-white", "border-mist");
      expect(second).not.toHaveClass("bg-burgundy");
    }
    // All three sit in the bar that stays at the bottom of the screen, main action first.
    const bar = add.parentElement!;
    expect(bar).toHaveClass("sticky", "bottom-0");
    expect(bar).toContainElement(retake);
    expect(bar).toContainElement(cancel);
    expect(add.compareDocumentPosition(retake) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Retake opens the rear camera, like the first photo. Cancel never submits the form.
    expect(retakeInput()).toHaveAttribute("type", "file");
    expect(retakeInput()).toHaveAttribute("accept", "image/*");
    expect(retakeInput()).toHaveAttribute("capture", "environment");
    expect(cancel).toHaveAttribute("type", "button");
    expect(screen.queryByText("Not now")).not.toBeInTheDocument();
  });

  it("cancel removes the uploaded photo, then goes back to the start", async () => {
    const calls = stubApi({ "POST /api/labels/read": read, [`DELETE /api/photos/${PHOTO}`]: { ok: true, body: { removed: true } } });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    await screen.findByLabelText("Producer");

    fireEvent.click(cancelButton());
    expect(screen.getByRole("status")).toHaveTextContent("Canceling…");
    expect(addButton()).toBeDisabled();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(sent(calls)).toEqual(["POST /api/labels/read", `DELETE /api/photos/${PHOTO}`]);
    // Nothing was added.
    expect(sent(calls)).not.toContain("POST /api/bottles");
  });

  it("stays put and says so when the photo could not be removed", async () => {
    stubApi({ "POST /api/labels/read": read, [`DELETE /api/photos/${PHOTO}`]: "offline" });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    fireEvent.change(await screen.findByLabelText("Vintage"), { target: { value: "2018" } });

    fireEvent.click(cancelButton());

    expect(await screen.findByText("That did not cancel. Try again.")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Vintage")).toHaveValue("2018");
    expect(cancelButton()).toBeEnabled();
  });

  it("retake uploads the new photo, removes the old one, and opens the confirm screen for the new one", async () => {
    const calls = stubApi({
      "POST /api/labels/read": read,
      "POST /api/photos": { ok: true, body: { id: RETAKEN } },
      [`DELETE /api/photos/${PHOTO}`]: { ok: true, body: { removed: true } },
    });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    await screen.findByLabelText("Producer");

    const file = shot();
    fireEvent.change(retakeInput(), { target: { files: [file] } });
    expect(screen.getByRole("status")).toHaveTextContent("Saving the new photo…");
    expect(addButton()).toBeDisabled();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/add?photo=${RETAKEN}`));
    // The old photo goes only after the new one is safely stored.
    expect(sent(calls)).toEqual(["POST /api/labels/read", "POST /api/photos", `DELETE /api/photos/${PHOTO}`]);
    expect(prepare).toHaveBeenCalledWith(file);
    expect((calls[1].body as FormData).get("photo")).toBeInstanceOf(Blob);
    expect(((calls[1].body as FormData).get("photo") as Blob).size).toBe(shrunk.size);
  });

  it("keeps the first photo and what was typed when the new photo does not save", async () => {
    const calls = stubApi({
      "POST /api/labels/read": read,
      "POST /api/photos": { ok: false, body: { error: "That photo is too large. Try taking it again." } },
    });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    fireEvent.change(await screen.findByLabelText("Vintage"), { target: { value: "2018" } });

    fireEvent.change(retakeInput(), { target: { files: [shot()] } });

    expect(await screen.findByText("That photo is too large. Try taking it again.")).toBeInTheDocument();
    expect(sent(calls)).not.toContain(`DELETE /api/photos/${PHOTO}`);
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByAltText("Label photo")).toHaveAttribute("src", `/api/photos/${PHOTO}`);
    expect(screen.getByLabelText("Vintage")).toHaveValue("2018");
    expect(addButton()).toBeEnabled();
  });

  it("still moves on to the new photo if the old one could not be removed", async () => {
    stubApi({
      "POST /api/labels/read": read,
      "POST /api/photos": { ok: true, body: { id: RETAKEN } },
      [`DELETE /api/photos/${PHOTO}`]: { ok: false },
    });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    await screen.findByLabelText("Producer");

    fireEvent.change(retakeInput(), { target: { files: [shot()] } });

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/add?photo=${RETAKEN}`));
  });

  it("does nothing when the camera is closed without a photo", async () => {
    const calls = stubApi({ "POST /api/labels/read": read });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);
    await screen.findByLabelText("Producer");

    fireEvent.change(retakeInput(), { target: { files: [] } });

    expect(sent(calls)).toEqual(["POST /api/labels/read"]);
    expect(addButton()).toBeEnabled();
  });

  it("offers both while the label is still being read", async () => {
    let finish!: (reply: Reply) => void;
    const calls = stubApi({
      "POST /api/labels/read": () => new Promise<Reply>((resolve) => (finish = resolve)),
      [`DELETE /api/photos/${PHOTO}`]: { ok: true, body: { removed: true } },
    });
    render(<ConfirmBottle photoId={PHOTO} prepare={prepare} />);

    expect(screen.getByRole("status")).toHaveTextContent("Reading the label…");
    expect(retakeInput()).toBeEnabled();
    fireEvent.click(cancelButton());

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(sent(calls)).toContain(`DELETE /api/photos/${PHOTO}`);
    finish(read);
  });

  it("starts from a fresh read for the new photo", async () => {
    stubApi({ "POST /api/labels/read": read });
    const { default: AddPage } = await import("@/app/add/page");
    const page = await AddPage({ searchParams: Promise.resolve({ photo: RETAKEN }) });
    // Each photo gets its own copy of the screen, so nothing typed for the last one carries over.
    const screenFor = (page.props.children as React.ReactElement<{ photoId: string }>);
    expect(screenFor.key).toBe(RETAKEN);
    expect(screenFor.props.photoId).toBe(RETAKEN);
  });
});
