import { describe, it } from "vitest";
import { compileCases } from "../../../fares/test/compile-cases.ts";

describe("fare compilation", () => {
  for (const [name, run] of compileCases) it(name, run);
});
