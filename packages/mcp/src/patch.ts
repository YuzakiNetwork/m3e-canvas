/* Small, targeted changes to a design: a script or an agent names one field by path and gives
 * it a new value, instead of sending the whole document back for one word changed. Built for
 * `patch_design` in tools.ts and for the HTTP API in http.ts, where a tiny request body matters.
 *
 * A path is the same notation `check.ts` already prints problems under: `groups[0].items[2].label`,
 * `frames[1].name`, `title`. It is parsed once and walked twice: to find the parent of the last
 * step (to fail early, by name, when a step in the middle does not exist) and to write the copy. */

export type PatchOp = { path: string; value: unknown } | { path: string; remove: true };

/** narrows `PatchOp`: structural "in" narrowing does not hold across a ternary's two branches,
 *  so this says plainly which op it is instead */
const isRemove = (op: PatchOp): op is { path: string; remove: true } => "remove" in op;

type Step = { key: string } | { index: number };

/** `foo`, `[3]`, or `foo[3]`: the steps a path is made of, in order. Rejects anything that is not
 *  a plain `key` or `key[index]` chain, so a path can never reach outside the document (no `..`,
 *  no leading `[`, no empty key). */
export function parsePath(path: string): Step[] | { problem: string } {
  const trimmed = path.trim();
  if (!trimmed) return { problem: "a path cannot be empty" };
  const steps: Step[] = [];
  const re = /^([A-Za-z_$][\w$]*)((?:\[\d+\])*)/y;
  let rest = trimmed;
  while (rest.length) {
    re.lastIndex = 0;
    const m = re.exec(rest);
    if (!m) return { problem: `"${path}" is not a path: expected a name, like groups[0].items[2].label` };
    steps.push({ key: m[1] });
    for (const idx of m[2].matchAll(/\[(\d+)\]/g)) steps.push({ index: Number(idx[1]) });
    rest = rest.slice(m[0].length);
    if (rest.startsWith(".")) rest = rest.slice(1);
    else if (rest.length) return { problem: `"${path}" is not a path: "${rest}" does not follow a name or an index` };
  }
  return steps;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Applies one step to get the next container, failing with the path walked so far (so the
 *  message points at exactly where the document and the path part ways) rather than at the end. */
function stepInto(value: unknown, step: Step, soFar: string): { value: unknown } | { problem: string } {
  if ("index" in step) {
    if (!Array.isArray(value)) return { problem: `${soFar} is not a list` };
    if (step.index < 0 || step.index >= value.length) return { problem: `${soFar} has no index ${step.index} (it holds ${value.length})` };
    return { value: value[step.index] };
  }
  if (!isRecord(value)) return { problem: `${soFar} is not an object` };
  if (!(step.key in value)) return { problem: `${soFar} has no field "${step.key}"` };
  return { value: value[step.key] };
}

/** `container[step] = value`, immutably: a shallow copy of just the array or object the step
 *  belongs to, so the rest of the document is shared with what was passed in, not rebuilt. An
 *  array step past its end by exactly one appends, the one freedom `stepInto` does not allow,
 *  since reading an index that is not there yet is never meant, but adding the next one is. */
function write(container: unknown, step: Step, value: unknown, soFar: string): { value: unknown } | { problem: string } {
  if ("index" in step) {
    if (!Array.isArray(container)) return { problem: `${soFar} is not a list` };
    if (step.index < 0 || step.index > container.length) return { problem: `${soFar} has no index ${step.index} (it holds ${container.length})` };
    const next = container.slice();
    if (value === undefined) {
      if (step.index === container.length) return { problem: `${soFar} has no index ${step.index} to remove` };
      next.splice(step.index, 1);
    } else {
      next[step.index] = value;
    }
    return { value: next };
  }
  if (!isRecord(container)) return { problem: `${soFar} is not an object` };
  const next = { ...container };
  if (value === undefined) delete next[step.key];
  else next[step.key] = value;
  return { value: next };
}

/** Rebuilds the chain of containers from the root down to where `steps` points, writing `value`
 *  (or, when it is undefined, removing that field or that index) at the end. Everything outside
 *  the chain is the same reference it was; nothing in the original document is mutated. */
function setAt(root: unknown, steps: Step[], value: unknown): { value: unknown } | { problem: string } {
  if (steps.length === 0) return { problem: "a path cannot be empty" };
  const chain: unknown[] = [root];
  let soFar = "";
  for (let i = 0; i < steps.length - 1; i++) {
    const step = steps[i];
    soFar += "index" in step ? `[${step.index}]` : soFar ? `.${step.key}` : step.key;
    const found = stepInto(chain[i], step, soFar || "the document");
    if ("problem" in found) return found;
    chain.push(found.value);
  }
  const last = steps[steps.length - 1];
  const built = write(chain[chain.length - 1], last, value, soFar || "the document");
  if ("problem" in built) return built;
  let out = built.value;
  for (let i = steps.length - 2; i >= 0; i--) {
    const next = write(chain[i], steps[i], out, i === 0 ? "the document" : soFar);
    if ("problem" in next) return next;
    out = next.value;
  }
  return { value: out };
}

/** A design with every op applied, in order, each against the result of the one before it; the
 *  first to fail stops the rest (nothing partial is ever handed back). `remove: true` deletes the
 *  field or, for a list index, that one entry; anything else sets it to `value`. */
export function applyPatch(doc: unknown, ops: readonly PatchOp[]): { value: unknown } | { problem: string } {
  let value: unknown = doc;
  for (const op of ops) {
    const steps = parsePath(op.path);
    if ("problem" in steps) return steps;
    const result = setAt(value, steps, isRemove(op) ? undefined : op.value);
    if ("problem" in result) return { problem: `${op.path}: ${result.problem}` };
    value = result.value;
  }
  return { value };
}
