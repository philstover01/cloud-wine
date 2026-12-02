import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// The research queue paces itself in real use; tests do not wait between wines.
process.env.RESEARCH_PACE_SECONDS ??= "0";

afterEach(() => {
  cleanup();
});
