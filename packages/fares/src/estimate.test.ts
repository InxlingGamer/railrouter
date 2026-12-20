import { describe, it } from "vitest";
import { estimateCases } from "../test/estimate-cases.ts";

describe("adult one-way fare estimates and compiled table validation", () => {
  for (const [name, run] of estimateCases) it(name, run);
});
