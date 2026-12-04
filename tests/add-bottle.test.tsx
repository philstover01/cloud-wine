import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { AddBottle } from "@/components/AddBottle";
import { renderEmptyHome } from "./render-home";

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
  router.push.mockReset();
  vi.unstubAllGlobals();
});

describe("add a bottle", () => {
  it("is on the home page and opens the rear camera in one tap", async () => {
    await renderEmptyHome();
    expect(input()).toHaveAttribute("type", "file");
    expect(input()).toHaveAttribute("accept", "image/*");
    expect(input()).toHaveAttribute("capture", "environment");
    // The label is the button: tapping it opens the camera with no step between.
    expect(screen.getByText("Add a bottle").tagName).toBe("LABEL");
  });

  it("has a tap target of at least 44px", () => {
    render(<AddBottle />);
    // min-h-12 is 48px: slim, and still above 44px.
    expect(screen.getByText("Add a bottle")).toHaveClass("min-h-12", "w-full");
  });

  it("is only the one button, with nothing taking room until there is something to say", () => {
    render(<AddBottle />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status")).toHaveClass("sr-only");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shrinks the photo, uploads it, and opens the confirm screen for it", async () => {
    const small = new Blob(["small"], { type: "image/jpeg" });
    const prepare = vi.fn(async () => small);
    const fetchMock = stubFetch({
      ok: true,
      body: { id: "2026/abc.jpg", url: "/api/photos/2026/abc.jpg" },
    });

    render(<AddBottle prepare={prepare} />);
    const file = photoFile();
    fireEvent.change(input(), { target: { files: [file] } });

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/add?photo=2026/abc.jpg"));
    expect(screen.getByRole("status")).toHaveTextContent("Reading the label…");
    // No second photo while the first is on its way to the confirm screen.
    expect(input()).toBeDisabled();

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
    expect(router.push).not.toHaveBeenCalled();
    await waitFor(() => expect(input()).not.toBeDisabled());
  });
});
