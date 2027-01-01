import { afterEach, vi } from "vitest";

/** Runs before every browser test file; add global styles and shared mocks here. */
afterEach(() => {
  vi.restoreAllMocks();
});
