import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddBottle } from "@/components/AddBottle";
import HomePage from "@/app/page";

const photoFile = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG_0001.jpg", { type: "image/jpeg" });
const input = () => screen.getByLabelText("Add a bottle") as HTMLInputElement;

function stubFetch(response: { ok: boolean; body: unknown }) {
  const fetchMock = vi.fn(async (...request: [RequestInfo | URL, RequestInit?]) => ({
    request,
    ok: response.ok,
    json: async () => response.body,
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("add a bottle", () => {
  it("is on the home page and opens the rear camera in one tap", () => {
    render(<HomePage />);
    expect(input()).toHaveAttribute("type", "file");
    expect(input()).toHaveAttribute("accept", "image/*");
    expect(input()).toHaveAttribute("capture", "environment");
    // The label is the button: tapping it opens the camera with no step between.
    expect(screen.getByText("Add a bottle").tagName).toBe("LABEL");
  });

  it("has a tap target of at least 44px", () => {
    render(<AddBottle />);
    // min-h-14 is 56px.
    expect(screen.getByText("Add a bottle")).toHaveClass("min-h-14", "w-full");
  });

  it("shrinks the photo, uploads it, and shows it back", async () => {
    const small = new Blob(["small"], { type: "image/jpeg" });
    const prepare = vi.fn(async () => small);
    const fetchMock = stubFetch({
      ok: true,
      body: { id: "2026/abc.jpg", url: "/api/photos/2026/abc.jpg" },
    });

    render(<AddBottle prepare={prepare} />);
    const file = photoFile();
    fireEvent.change(input(), { target: { files: [file] } });

    const shown = await screen.findByAltText("Label photo");
    expect(shown).toHaveAttribute("src", "/api/photos/2026/abc.jpg");
    expect(screen.getByText(/Photo saved\./)).toBeInTheDocument();

    expect(prepare).toHaveBeenCalledWith(file);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/photos");
    expect(init?.method).toBe("POST");
    const sent = (init?.body as FormData).get("photo") as File;
    expect(sent.size).toBe(small.size);
  });

  it("says so plainly when the photo does not save, and lets you try again", async () => {
    stubFetch({ ok: false, body: { error: "That photo is too large. Try taking it again." } });
    render(<AddBottle prepare={async (file) => file} />);
    fireEvent.change(input(), { target: { files: [photoFile()] } });

    expect(await screen.findByText("That photo is too large. Try taking it again.")).toBeInTheDocument();
    expect(screen.queryByAltText("Label photo")).not.toBeInTheDocument();
    await waitFor(() => expect(input()).not.toBeDisabled());
  });

  it("counts several photos taken in a row", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        n += 1;
        return { ok: true, json: async () => ({ id: `2026/${n}.jpg`, url: `/api/photos/2026/${n}.jpg` }) };
      }),
    );
    render(<AddBottle prepare={async (file) => file} />);
    fireEvent.change(input(), { target: { files: [photoFile()] } });
    await screen.findByText(/Photo saved\./);
    fireEvent.change(input(), { target: { files: [photoFile()] } });

    expect(await screen.findByText(/2 photos saved\./)).toBeInTheDocument();
    expect(screen.getAllByAltText("Label photo")).toHaveLength(2);
  });
});
