import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_OUTPUT, buildDemoHtml } from "../scripts/build-demo";

describe("demo/horizon-demo.html", () => {
  it("is up to date with demo/src and lib/board.ts (run `npm run build:demo` if this fails)", async () => {
    expect(readFileSync(DEMO_OUTPUT, "utf8")).toBe(await buildDemoHtml());
  });
});
