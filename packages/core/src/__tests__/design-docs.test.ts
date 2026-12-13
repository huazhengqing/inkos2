import { it, expect } from "vitest";
import { assertSafeTruthFileName } from "../harness/tools/longform-edits.js";
import { classifyTruthAuthority } from "../interaction/truth-authority.js";

it("accepts optional design documents as foundation truth", () => {
  const paths = [
    "design/world_bible.md",
    "design/world/regions.md",
    "design/relationships.md",
    "design/foreshadowing.md",
    "design/volumes/volume-001.md",
  ];
  for (const path of paths) {
    expect(assertSafeTruthFileName(path)).toBe(path);
    expect(classifyTruthAuthority(path)).toBe("foundation");
  }
});

it("rejects malformed optional design paths", () => {
  expect(() => assertSafeTruthFileName("design/volumes/volume-1.md")).toThrow();
  expect(() => assertSafeTruthFileName("../design/world_bible.md")).toThrow();
});
