import { describe, expect, it } from "vitest";
import type { Doc } from "../../../lib/tokens";
import { outlineCsv, outlineOf } from "./outline";

const item = (kind: string, label: string, over: Partial<Record<string, unknown>> = {}) => ({ id: label, kind, label, icon: null, variant: "filled", ...over }) as unknown as Doc["groups"][number]["items"][number];

const doc: Doc = {
  title: "Recipes",
  brief: "",
  paletteKey: "default",
  frame: "phone",
  frames: [
    { id: "f1", name: "Home", x: 0, y: 0 },
    { id: "f2", name: "Search", x: 500, y: 0 },
  ],
  groups: [
    { id: "g1", x: 10, y: 10, axis: "y", items: [item("topAppBar", "Recipes"), item("listItem", "Weeknight pasta", { note: "most-cooked recipes" })] },
    { id: "g2", x: 510, y: 10, axis: "y", items: [item("searchBar", "Search recipes")] },
  ],
};

describe("outlineOf", () => {
  it("lists every part under its own screen, in order", () => {
    const rows = outlineOf(doc);
    expect(rows.map((r) => [r.screen, r.order, r.kind, r.label])).toEqual([
      ["Home", 1, "topAppBar", "Recipes"],
      ["Home", 2, "listItem", "Weeknight pasta"],
      ["Search", 1, "searchBar", "Search recipes"],
    ]);
    expect(rows[1].note).toBe("most-cooked recipes");
  });

  it("falls back to one screen named for the document when the canvas is blank", () => {
    const blank: Doc = { ...doc, frame: "blank", frames: [] };
    const rows = outlineOf(blank);
    expect(rows.every((r) => r.screen === "Recipes")).toBe(true);
    expect(rows).toHaveLength(3);
  });
});

describe("outlineCsv", () => {
  it("writes a header and quotes a field that holds a comma", () => {
    const withComma: Doc = { ...doc, groups: [{ id: "g1", x: 10, y: 10, axis: "y", items: [item("listItem", "Eggs, milk, bread")] }] };
    const csv = outlineCsv(withComma);
    expect(csv.split("\n")[0]).toBe("screen,order,kind,label,variant,note");
    expect(csv).toContain('"Eggs, milk, bread"');
    expect(csv.endsWith("\n")).toBe(true);
  });
});
