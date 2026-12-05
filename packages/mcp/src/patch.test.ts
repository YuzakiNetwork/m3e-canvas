import { describe, expect, it } from "vitest";
import { applyPatch, parsePath } from "./patch";

describe("parsePath", () => {
  it("reads a plain key", () => {
    expect(parsePath("title")).toEqual([{ key: "title" }]);
  });
  it("reads a key, an index, and more of both", () => {
    expect(parsePath("groups[0].items[2].label")).toEqual([{ key: "groups" }, { index: 0 }, { key: "items" }, { index: 2 }, { key: "label" }]);
  });
  it("reads an index right after another", () => {
    expect(parsePath("frames[1][2]")).toEqual([{ key: "frames" }, { index: 1 }, { index: 2 }]);
  });
  it("refuses an empty path", () => {
    expect(parsePath("  ")).toEqual({ problem: "a path cannot be empty" });
  });
  it("refuses a path that does not start with a name", () => {
    expect(parsePath("[0].title")).toHaveProperty("problem");
  });
  it("refuses a stray dot or bracket", () => {
    expect(parsePath("groups..items")).toHaveProperty("problem");
    expect(parsePath("groups[0]x")).toHaveProperty("problem");
  });
});

describe("applyPatch", () => {
  const doc = { title: "Recipes", groups: [{ id: "g1", items: [{ id: "i1", label: "Search" }, { id: "i2", label: "Save" }] }], frames: [{ id: "f1", name: "Home" }] };

  it("sets a top-level field, leaving the rest the same object", () => {
    const result = applyPatch(doc, [{ path: "title", value: "Meal Planner" }]);
    expect(result).toEqual({ value: { ...doc, title: "Meal Planner" } });
    if ("value" in result) {
      // untouched branches are the same reference, not rebuilt
      expect((result.value as typeof doc).groups).toBe(doc.groups);
    }
  });

  it("sets a deeply nested field without disturbing its siblings", () => {
    const result = applyPatch(doc, [{ path: "groups[0].items[1].label", value: "Save for later" }]);
    expect("problem" in result).toBe(false);
    if ("value" in result) {
      const out = result.value as typeof doc;
      expect(out.groups[0].items[1].label).toBe("Save for later");
      expect(out.groups[0].items[0]).toBe(doc.groups[0].items[0]);
      expect(doc.groups[0].items[1].label).toBe("Save");
    }
  });

  it("applies several ops in order, each against the one before it", () => {
    const result = applyPatch(doc, [
      { path: "groups[0].items[0].label", value: "Find" },
      { path: "groups[0].items[0].variant", value: "filled" },
    ]);
    if ("value" in result) {
      const item = (result.value as typeof doc).groups[0].items[0] as Record<string, unknown>;
      expect(item.label).toBe("Find");
      expect(item.variant).toBe("filled");
    } else {
      throw new Error(result.problem);
    }
  });

  it("appends to a list at exactly its length", () => {
    const result = applyPatch(doc, [{ path: "groups[0].items[2]", value: { id: "i3", label: "Share" } }]);
    if ("value" in result) expect((result.value as typeof doc).groups[0].items).toHaveLength(3);
    else throw new Error(result.problem);
  });

  it("removes a field", () => {
    const result = applyPatch(doc, [{ path: "groups[0].items[0].label", remove: true }]);
    if ("value" in result) expect("label" in (result.value as typeof doc).groups[0].items[0]).toBe(false);
    else throw new Error(result.problem);
  });

  it("removes a list entry, shifting the rest down", () => {
    const result = applyPatch(doc, [{ path: "groups[0].items[0]", remove: true }]);
    if ("value" in result) {
      const items = (result.value as typeof doc).groups[0].items;
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe("i2");
    } else throw new Error(result.problem);
  });

  it("names where it stopped matching the document", () => {
    const result = applyPatch(doc, [{ path: "groups[0].items[9].label", value: "x" }]);
    expect(result).toEqual({ problem: "groups[0].items[9].label: groups[0].items[9] has no index 9 (it holds 2)" });
  });

  it("stops at the first op that fails and never applies the rest", () => {
    const result = applyPatch(doc, [
      { path: "groups[0].items[0].label", value: "changed" },
      { path: "nowhere[0].x", value: 1 },
    ]);
    expect("problem" in result).toBe(true);
  });
});
