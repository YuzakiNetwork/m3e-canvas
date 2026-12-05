import { estimatedWidths } from "../../../lib/widths";
import { frameOfGroup, type Doc, type Frame, type Group, type Item } from "../../../lib/tokens";

/* A design as a flat table instead of a document to parse: one row per part, in reading order,
 * screen by screen. For `export_design_csv` in tools.ts, for handing a design to a spreadsheet,
 * a tracker or a reviewer who does not open M3E Canvas. get_build_prompt already turns a design
 * into the prose an agent builds from; this is the same information shaped for a different
 * reader, not a second way of writing the first. */

export type OutlineRow = {
  screen: string;
  order: number;
  kind: string;
  label: string;
  variant: string;
  note: string;
};

/** one field, as a CSV reader expects it: quoted, with its own quotes doubled, whenever it holds
 *  a comma, a quote or a line break; left bare otherwise, which is most fields, most of the time */
function cell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const row = (fields: readonly string[]) => fields.map(cell).join(",");

/** The groups of one frame, in the order Tidy would stack them: top to bottom, left to right
 *  where two sit at the same height. Free groups keep their place in the document instead, since
 *  nothing orders their parts for them. */
function groupsOf(frame: Frame, groups: Group[], widths: Record<string, number>): Group[] {
  return groups.filter((g) => frameOfGroup(g, [frame], widths)?.id === frame.id).sort((a, b) => a.y - b.y || a.x - b.x);
}

const partOf = (it: Item) => [it.kind, it.label, it.variant ?? "", it.note ?? ""] as const;

/** The rows of a design, screen by screen; a design with no screens (a free canvas) is one
 *  screen named for the document's own title, so a blank-frame sketch still makes a table. */
export function outlineOf(doc: Doc): OutlineRow[] {
  const widths = estimatedWidths(doc.groups, doc.theme);
  const rows: OutlineRow[] = [];
  const screens = doc.frame === "phone" && doc.frames.length ? doc.frames : [{ id: "", name: doc.title || "Canvas", x: 0, y: 0 } as Frame];
  for (const frame of screens) {
    const name = frame.name || "(untitled)";
    const groups = doc.frame === "phone" && doc.frames.length ? groupsOf(frame, doc.groups, widths) : doc.groups;
    let order = 0;
    for (const group of groups) {
      for (const it of group.items) {
        order += 1;
        const [kind, label, variant, note] = partOf(it);
        rows.push({ screen: name, order, kind, label, variant, note });
      }
    }
  }
  return rows;
}

export function outlineCsv(doc: Doc): string {
  const lines = [row(["screen", "order", "kind", "label", "variant", "note"])];
  for (const r of outlineOf(doc)) lines.push(row([r.screen, String(r.order), r.kind, r.label, r.variant, r.note]));
  /* a trailing newline, as a file of lines ends; the only line a blank design has is the header */
  return `${lines.join("\n")}\n`;
}
