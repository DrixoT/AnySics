import type { Analysis, Force } from "../analyze/api";
import { fmt, terms } from "../analyze/freeBody";
import { forceSymbol } from "../canvas/forces";
import { bodyNoun } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import { acute, forceTerm, slopeOf } from "./axes";

/** One of the solver's forces on a body, taken apart along that body's chosen x and y axes. */
export type SolutionForce = Force & { symbol: string; x: number; y: number; xTerm: string; yTerm: string };
/** Newton's second law on one chosen axis, written with the solver's numbers. */
export type SolutionRow = {
  axis: "x" | "y";
  /** ΣFx = T − mg sin θ − f */
  terms: string;
  /** "m·ax", or "0" when the acceleration has no part along this axis. */
  rhs: string;
  /** 20.70 − 9.80 − 5.09 = 5.80 N */
  sum: string;
  /** 2.0 × 2.90 = 5.80 N */
  product: string;
  balanced: boolean;
};
export type SolutionBody = {
  bodyId: string; label: string; noun: string; mass: number; axisDeg: number; slopeDeg: number | null;
  /** The real acceleration's size and direction (null at rest). */
  accel: number; directionDeg: number | null;
  forces: SolutionForce[]; rows: [SolutionRow, SolutionRow];
};
/** One step of the solve: what it comes from, its line(s) and the bodies whose equations it uses. */
export type SolutionStep = { from: string; lines: string[]; bodyIds: string[] };
/**
 * The solver's answer written on the student's axes. `derived` is true only when every step reproduced the solver's
 * number; otherwise `steps` is empty and only the balanced rows can be shown. `results` are the solver's own numbers
 * for every unknown (acceleration first), whether or not the steps reached them.
 */
export type Solution = { bodies: SolutionBody[]; steps: SolutionStep[]; derived: boolean; results: { symbol: string; value: string; bodyIds: string[] }[] };

type Kind = "accel" | "tension" | "normal" | "static" | "kinetic" | "other";
type Unknown = { id: string; kind: Kind; base: string; bodyIds: string[]; reference: number; sym: string };
/** One term of an equation written as Σ k·value = 0: `text` reads k·value, `den` reads k without the value. */
type Part = { k: number; text: string; den: string; unknown: string | null; known: number };
/** `lead` is what the equation is (ΣFx, sliding friction), `of` the body it belongs to when several could. */
type Equation = { lead: string; of: string; bodyIds: string[]; parts: Part[] };

const rad = (deg: number) => deg * Math.PI / 180;
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";
const sub = (index: number) => String(index).split("").map((digit) => SUBSCRIPT[Number(digit)]).join("");
const withSub = (symbol: string, index: number | null) => index === null ? symbol : symbol === "mg" ? `m${sub(index)}g` : `${symbol}${sub(index)}`;
/** Which unknown a "solved together" step names: the acceleration first, then tension, the normal force and friction. */
const PREFER: Kind[] = ["accel", "tension", "normal", "static", "kinetic", "other"];
const agreesWith = (unknown: Unknown, value: number) => unknown.kind === "accel"
  ? Math.abs(value - unknown.reference) <= 0.02
  : Math.abs(value - unknown.reference) <= Math.max(0.05, 0.01 * Math.abs(unknown.reference));
/** Equations by name, those of one body together: "ΣFx and ΣFy of block A, ΣFy of block B". */
const named = (equations: Equation[]) => [...new Set(equations.map(({ of }) => of))]
  .map((of) => `${listed(equations.filter((equation) => equation.of === of).map(({ lead }) => lead))}${of ? ` of ${of}` : ""}`).join(", ");
const listed = (items: string[]) => items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const unit = (unknown: Unknown) => unknown.kind === "accel" ? "m/s²" : "N";
/** A run of parts as a sum in symbols (with brackets when it has more than one term) and in numbers. */
function sumOf(parts: { value: number; term: string }[]) {
  const shown = parts.filter(({ value }) => Math.abs(value) >= 0.005), data = terms(parts, (part) => part);
  return { ...data, many: shown.length > 1 };
}

/** The body's real motion: its acceleration's size and direction, or null when it stays where it is. */
function motionOf(reference: Analysis, bodyId: string) {
  const motion = reference.regime === "moving" ? reference.motion.find((item) => item.bodyId === bodyId) : undefined;
  const size = motion ? motion.acceleration ?? reference.acceleration : 0;
  return motion && Math.abs(size) >= 0.005 ? { size, directionDeg: motion.directionDeg } : null;
}

function bodyRows(body: Body, forces: SolutionForce[], axisDeg: number, motion: { size: number; directionDeg: number } | null): [SolutionRow, SolutionRow] {
  const row = (axis: "x" | "y"): SolutionRow => {
    const data = terms(forces, (force) => ({ value: axis === "x" ? force.x : force.y, term: axis === "x" ? force.xTerm : force.yTerm }));
    const part = motion ? motion.size * Math.cos(rad(motion.directionDeg - axisDeg - (axis === "x" ? 0 : 90))) : 0;
    const moving = Math.abs(part) >= 0.005, ma = body.mass * part;
    return {
      axis, terms: `ΣF${axis} = ${data.text}`, rhs: moving ? `m·a${axis}` : "0",
      sum: data.text === "0" ? "0.00 N" : `${data.sum} = ${fmt(data.total)} N`,
      product: moving ? `${fmt(body.mass, 1)} × ${fmt(part)} = ${fmt(ma)} N` : "0.00 N",
      balanced: Math.abs(data.total - ma) <= Math.max(0.06, 0.02 * Math.max(Math.abs(data.total), Math.abs(ma))),
    };
  };
  return [row("x"), row("y")];
}

/** μ between a body and what exerts its friction: the surface's, or the upper block's when one block rides on another. */
function frictionMu(scene: Scene, body: Body, exertedBy: string, kind: "muS" | "muK") {
  const surface = scene.surfaces.find(({ id }) => id === exertedBy);
  if (surface) return surface[kind];
  const other = scene.bodies.find(({ id }) => id === exertedBy);
  const top = other?.onBodyId === body.id ? other : body.onBodyId === other?.id ? body : null;
  return top?.[kind] ?? null;
}

/** Solves a small linear system by elimination; null when it has no single answer. */
function solveLinear(matrix: number[][], rhs: number[]) {
  const n = rhs.length, rows = matrix.map((row, index) => [...row, rhs[index]]);
  for (let col = 0; col < n; col++) {
    const pivot = rows.slice(col).reduce((best, row, index) => Math.abs(row[col]) > Math.abs(rows[best][col]) ? col + index : best, col);
    if (Math.abs(rows[pivot][col]) < 1e-9) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    for (let row = 0; row < n; row++) if (row !== col) {
      const factor = rows[row][col] / rows[col][col];
      for (let k = col; k <= n; k++) rows[row][k] -= factor * rows[col][k];
    }
  }
  return rows.map((row, index) => row[n] / row[index]);
}

function* subsets<T>(items: T[], size: number, start = 0): Generator<T[]> {
  if (size === 0) { yield []; return; }
  for (let index = start; index <= items.length - size; index++) for (const rest of subsets(items, size - 1, index + 1)) yield [items[index], ...rest];
}

/**
 * The solver's answer written on each body's chosen axes (`axes`: body id → x-axis angle in degrees): every force split
 * into components, ΣF = m·a on both axes with the numbers, and the unknowns (normal forces, static friction, tensions
 * and accelerations) solved step by step, each step checked against the solver's own number.
 */
export function solutionOf(scene: Scene, reference: Analysis, axes: Record<string, number>): Solution | null {
  if (!reference.supported) return null;
  const many = scene.bodies.length > 1;
  const indexOf = (bodyId: string) => scene.bodies.findIndex(({ id }) => id === bodyId) + 1;
  const bodies = scene.bodies.flatMap<SolutionBody>((body) => {
    const own = reference.forces.filter((force) => force.bodyId === body.id);
    if (!own.length) return [];
    const axisDeg = ((Math.round(axes[body.id] ?? 0) % 360) + 360) % 360, slopeDeg = slopeOf(scene, body), motion = motionOf(reference, body.id);
    const forces = own.map<SolutionForce>((force) => {
      const symbol = forceSymbol(force.type) ?? force.type, angle = acute(force.angleDeg, axisDeg), difference = rad(force.angleDeg - axisDeg);
      return { ...force, symbol, x: force.magnitude * Math.cos(difference), y: force.magnitude * Math.sin(difference), xTerm: forceTerm({ symbol }, angle, "x", slopeDeg), yTerm: forceTerm({ symbol }, angle, "y", slopeDeg) };
    });
    return [{ bodyId: body.id, label: body.label, noun: bodyNoun(body), mass: body.mass, axisDeg, slopeDeg, accel: motion?.size ?? 0, directionDeg: motion?.directionDeg ?? null, forces, rows: bodyRows(body, forces, axisDeg, motion) }];
  });
  const results: Solution["results"] = [];
  const undone = (): Solution => ({ bodies, steps: [], derived: false, results });

  // The unknowns. Two ends of one rope are one tension when the solver gives them the same size.
  const unknowns = new Map<string, Unknown>();
  const add = (id: string, kind: Kind, base: string, bodyId: string, value: number) => {
    const known = unknowns.get(id);
    if (known) { if (!known.bodyIds.includes(bodyId)) known.bodyIds.push(bodyId); return id; }
    unknowns.set(id, { id, kind, base, bodyIds: [bodyId], reference: value, sym: base });
    return id;
  };
  const unknownOf = (force: Force) => {
    if (force.type === "gravity" || force.type === "applied" || force.type === "spring") return null;
    const base = forceSymbol(force.type) ?? force.type;
    if (force.type === "normal") return add(`N|${force.bodyId}|${force.exertedBy}`, "normal", base, force.bodyId, force.magnitude);
    if (force.type === "friction") {
      const kind = force.regime === "kinetic" ? "kinetic" : "static";
      return add(`${kind}|${force.bodyId}|${force.exertedBy}`, kind, base, force.bodyId, force.magnitude);
    }
    if (force.type === "tension") {
      const ends = reference.forces.filter((other) => other.type === "tension" && other.exertedBy === force.exertedBy);
      const one = ends.every((end) => Math.abs(end.magnitude - force.magnitude) <= 0.01);
      return add(one ? `T|${force.exertedBy}` : `T|${force.exertedBy}|${force.bodyId}`, "tension", base, force.bodyId, force.magnitude);
    }
    return add(`${force.type}|${force.bodyId}|${force.exertedBy}`, "other", base, force.bodyId, force.magnitude);
  };
  // One acceleration for bodies joined by a rope that the solver moves at the same rate; none for a body at rest.
  const group = new Map<string, string>();
  const find = (id: string): string => group.get(id) === id || !group.has(id) ? id : find(group.get(id)!);
  for (const body of bodies) if (body.directionDeg !== null) group.set(body.bodyId, body.bodyId);
  for (const rope of scene.ropes) {
    const from = bodies.find(({ bodyId }) => bodyId === rope.fromBodyId), to = bodies.find(({ bodyId }) => bodyId === rope.toBodyId);
    if (from?.directionDeg != null && to?.directionDeg != null && Math.abs(from.accel - to.accel) <= 0.02) group.set(find(to.bodyId), find(from.bodyId));
  }
  const accelOf = (body: SolutionBody) => body.directionDeg === null ? null : add(`a|${find(body.bodyId)}`, "accel", "a", body.bodyId, body.accel);
  const unknownIds = new Map<Force, string | null>(reference.forces.map((force) => [force, unknownOf(force)]));
  for (const body of bodies) accelOf(body);

  // Symbols: a subscript only where two bodies (or two ropes) would otherwise share one.
  const entityNames = new Map<object | string, string>();
  const entities = [
    ...reference.forces.filter((force) => !unknownIds.get(force)).map((force) => ({ key: force as object | string, base: forceSymbol(force.type) ?? force.type, bodyIds: [force.bodyId] })),
    ...[...unknowns.values()].map((unknown) => ({ key: unknown.id as object | string, base: unknown.base, bodyIds: unknown.bodyIds })),
  ];
  for (const base of new Set(entities.map((entity) => entity.base))) {
    const same = entities.filter((entity) => entity.base === base);
    const distinct = same.every((entity) => entity.bodyIds.length === 1) && new Set(same.map((entity) => entity.bodyIds[0])).size === same.length;
    same.forEach((entity, index) => entityNames.set(entity.key, same.length < 2 && !(base === "mg" && many) ? base : withSub(base, distinct || base === "mg" ? indexOf(entity.bodyIds[0]) : index + 1)));
  }
  for (const unknown of unknowns.values()) unknown.sym = entityNames.get(unknown.id)!;
  results.push(...[...unknowns.values()].sort((a, b) => PREFER.indexOf(a.kind) - PREFER.indexOf(b.kind)).map((unknown) => ({ symbol: unknown.sym, value: `${fmt(unknown.reference)} ${unit(unknown)}`, bodyIds: unknown.bodyIds })));
  const massOf = (bodyId: string) => many ? `m${sub(indexOf(bodyId))}` : "m";

  // ΣF = m·a on each body's own x and y axes, written as Σ k·value = 0.
  const equations: Equation[] = bodies.flatMap((body) => (["x", "y"] as const).map((axis) => {
    const axisLine = body.axisDeg + (axis === "x" ? 0 : 90), originals = reference.forces.filter((item) => item.bodyId === body.bodyId);
    const parts = body.forces.flatMap<Part>((force, index) => {
      const k = Math.cos(rad(force.angleDeg - axisLine));
      if (Math.abs(k) < 1e-9) return [];
      const original = originals[index], id = unknownIds.get(original) ?? null;
      const symbol = id ? unknowns.get(id)!.sym : entityNames.get(original)!;
      const text = forceTerm({ symbol }, acute(force.angleDeg, body.axisDeg), axis, body.slopeDeg);
      return [{ k, text, den: text.slice(symbol.length).trim(), unknown: id, known: id ? 0 : force.magnitude }];
    });
    const accel = accelOf(body);
    if (accel) {
      const k = -body.mass * Math.cos(rad(body.directionDeg! - axisLine));
      if (Math.abs(k) >= 1e-9) {
        const factor = forceTerm({ symbol: "" }, acute(body.directionDeg!, body.axisDeg), axis, body.slopeDeg).trim(), mass = massOf(body.bodyId);
        parts.push({ k, text: `${mass}${unknowns.get(accel)!.sym}${factor ? ` ${factor}` : ""}`, den: `${mass}${factor ? ` ${factor}` : ""}`, unknown: accel, known: 0 });
      }
    }
    return { lead: `ΣF${axis}`, of: many ? `${body.noun} ${body.label}` : "", bodyIds: [body.bodyId], parts };
  }));
  // Sliding friction tied to its normal force: f = μk·N.
  const ties = [...unknowns.values()].flatMap((unknown) => {
    if (unknown.kind !== "kinetic") return [];
    const [, bodyId, exertedBy] = unknown.id.split("|"), body = scene.bodies.find(({ id }) => id === bodyId)!, normal = unknowns.get(`N|${bodyId}|${exertedBy}`);
    const mu = frictionMu(scene, body, exertedBy, "muK");
    return normal && mu != null ? [{ friction: unknown, normal, mu, bodyId }] : [];
  });
  const tieEquations: Equation[] = ties.map(({ friction, normal, mu, bodyId }) => ({
    lead: "sliding friction", of: ties.length > 1 ? `${bodyNoun(scene.bodies.find(({ id }) => id === bodyId)!)} ${scene.bodies.find(({ id }) => id === bodyId)!.label}` : "",
    bodyIds: [bodyId],
    parts: [{ k: 1, text: friction.sym, den: "", unknown: friction.id, known: 0 }, { k: -mu, text: `μk·${normal.sym}`, den: "μk", unknown: normal.id, known: 0 }],
  }));
  const holds = [...unknowns.values()].flatMap((unknown) => {
    if (unknown.kind !== "static") return [];
    const [, bodyId, exertedBy] = unknown.id.split("|"), normal = unknowns.get(`N|${bodyId}|${exertedBy}`);
    const mu = frictionMu(scene, scene.bodies.find(({ id }) => id === bodyId)!, exertedBy, "muS");
    return normal && mu != null ? [{ friction: unknown, normal, mu, bodyId }] : [];
  });

  const values = new Map<string, number>(), steps: SolutionStep[] = [];
  const valueOf = (part: Part) => part.unknown ? values.get(part.unknown) ?? NaN : part.known;
  const open = (equation: Equation) => [...new Set(equation.parts.flatMap(({ unknown }) => unknown && !values.has(unknown) ? [unknown] : []))];
  const checked = new Set<string>();
  const settle = (unknown: Unknown, value: number) => {
    values.set(unknown.id, value);
    if (!agreesWith(unknown, value)) return false;
    // Friction that holds a body still stays within μs·N.
    for (const hold of holds) if (!checked.has(hold.friction.id) && values.has(hold.friction.id) && values.has(hold.normal.id)) {
      checked.add(hold.friction.id);
      steps.push({ from: "static friction", bodyIds: [hold.bodyId], lines: [`${hold.friction.sym} ≤ μs·${hold.normal.sym}: ${fmt(values.get(hold.friction.id)!)} ≤ ${fmt(hold.mu * values.get(hold.normal.id)!)}`] });
    }
    return true;
  };
  /** Solves Σ k·value = 0 for one unknown, every other value known: its line in symbols and numbers, and its value. */
  const solveFor = (parts: Part[], unknown: Unknown) => {
    const mine = parts.filter((part) => part.unknown === unknown.id), others = parts.filter((part) => part.unknown !== unknown.id);
    const k = mine.reduce((total, part) => total + part.k, 0), sign = Math.sign(k);
    const top = sumOf(others.map((part) => ({ value: -sign * part.k * valueOf(part), term: part.text })));
    const bottom = sumOf(mine.map((part) => ({ value: sign * part.k, term: part.den || "1" })));
    const value = top.total / Math.abs(k), result = `${fmt(value)} ${unit(unknown)}`;
    if (mine.length === 1 && Math.abs(Math.abs(k) - 1) < 1e-9) return { value, line: `${unknown.sym} = ${top.text}${top.many ? ` = ${top.sum}` : ""} = ${result}` };
    const masses = mine.every((part) => /^m[₀-₉]*$/.test(part.den));
    // The division in numbers must compute as written: more digits where two would not, else straight to the result.
    const division = [2, 3, 4].map((digits) => [fmt(top.total, digits), fmt(Math.abs(k), masses ? 1 : digits)])
      .find(([over, under]) => fmt(Number(over.replace("−", "-")) / Number(under)) === fmt(value));
    return { value, line: `${unknown.sym} = ${top.many ? `(${top.text})` : top.text} / ${bottom.many ? `(${bottom.text})` : bottom.text} = ${division ? `${division[0]} / ${division[1]} = ` : ""}${result}` };
  };
  /** An equation in numbers, unknowns on the left: 0.87T − 0.50N − 1.73a = 0.00. */
  const inNumbers = (equation: Equation) => {
    const groups = open(equation).map((id) => ({ id, k: equation.parts.filter((part) => part.unknown === id).reduce((total, part) => total + part.k, 0) }));
    const known = equation.parts.filter((part) => !part.unknown || values.has(part.unknown)).reduce((total, part) => total + part.k * valueOf(part), 0);
    const left = terms(groups, ({ id, k }) => ({ value: k, term: `${Math.abs(Math.abs(k) - 1) < 0.005 ? "" : fmt(Math.abs(k))}${unknowns.get(id)!.sym}` }));
    return `${left.text} = ${fmt(-known)}`;
  };
  const prefer = (ids: string[]) => [...ids].sort((a, b) => PREFER.indexOf(unknowns.get(a)!.kind) - PREFER.indexOf(unknowns.get(b)!.kind));
  const pool = [...equations, ...tieEquations];

  while (values.size < unknowns.size) {
    // Sliding friction once its normal force is known (before anything else gives f a longer way).
    const tie = ties.find(({ friction, normal }) => !values.has(friction.id) && values.has(normal.id));
    if (tie) {
      const value = tie.mu * values.get(tie.normal.id)!;
      steps.push({ from: named([tieEquations[ties.indexOf(tie)]]), bodyIds: [tie.bodyId], lines: [`${tie.friction.sym} = μk·${tie.normal.sym} = ${fmt(tie.mu)} × ${fmt(values.get(tie.normal.id)!)} = ${fmt(value)} N`] });
      if (!settle(tie.friction, value)) return undone();
      continue;
    }
    // An equation left with only a sliding friction and its normal force: f = μk·N leaves N alone.
    const pair = equations.flatMap((equation) => {
      const ids = open(equation), tie = ties.find(({ friction, normal }) => ids.length === 2 && ids.includes(friction.id) && ids.includes(normal.id));
      return tie ? [{ equation, tie }] : [];
    })[0];
    if (pair) {
      const { equation, tie } = pair, f = tie.friction.sym;
      const parts = equation.parts.map((part) => part.unknown !== tie.friction.id ? part : { ...part, k: part.k * tie.mu, text: `μk·${tie.normal.sym}${part.text.slice(f.length)}`, den: `μk${part.den ? ` ${part.den}` : ""}`, unknown: tie.normal.id });
      const { value, line } = solveFor(parts, tie.normal);
      steps.push({ from: named([equation, tieEquations[ties.indexOf(tie)]]), lines: [line], bodyIds: equation.bodyIds });
      if (!settle(tie.normal, value)) return undone();
      continue;
    }
    // An equation with one unknown gives it; the shortest one first.
    const single = equations.filter((equation) => open(equation).length === 1).sort((a, b) => a.parts.length - b.parts.length)[0];
    if (single) {
      const unknown = unknowns.get(open(single)[0])!, { value, line } = solveFor(single.parts, unknown);
      steps.push({ from: named([single]), lines: [line], bodyIds: single.bodyIds });
      if (!settle(unknown, value)) return undone();
      continue;
    }
    // Two equations in the same two unknowns, added or subtracted so that one cancels.
    let combined: { parts: Part[]; unknown: Unknown; from: string; bodyIds: string[] } | null = null;
    for (const [first, second] of subsets(pool, 2)) {
      const ids = open(first), others = open(second);
      if (ids.length !== 2 || others.length !== 2 || !ids.every((id) => others.includes(id))) continue;
      for (const keep of prefer(ids)) {
        const cancel = ids.find((id) => id !== keep)!, k1 = first.parts.filter((part) => part.unknown === cancel).reduce((total, part) => total + part.k, 0), k2 = second.parts.filter((part) => part.unknown === cancel).reduce((total, part) => total + part.k, 0);
        const sign = Math.abs(k1 - k2) < 1e-6 * Math.max(1, Math.abs(k1)) ? -1 : Math.abs(k1 + k2) < 1e-6 * Math.max(1, Math.abs(k1)) ? 1 : 0;
        if (!sign) continue;
        const parts = [...first.parts, ...second.parts.map((part) => ({ ...part, k: part.k * sign }))].filter((part) => part.unknown !== cancel);
        // Two equations that are one equation (a hanging block's ΣFx and ΣFy on 45° axes) cancel both unknowns at once.
        if (Math.abs(parts.filter((part) => part.unknown === keep).reduce((total, part) => total + part.k, 0)) < 1e-9) continue;
        combined = { parts, unknown: unknowns.get(keep)!, from: `${named([first])} ${sign > 0 ? "+" : "−"} ${named([second])}, ${unknowns.get(cancel)!.sym} cancels`, bodyIds: [...new Set([...first.bodyIds, ...second.bodyIds])] };
        break;
      }
      if (combined) break;
    }
    if (combined) {
      const { value, line } = solveFor(combined.parts, combined.unknown);
      steps.push({ from: combined.from, lines: [line], bodyIds: combined.bodyIds });
      if (!settle(combined.unknown, value)) return undone();
      continue;
    }
    // Otherwise the fewest equations that hold as many unknowns are solved together.
    // ponytail: tries every subset; fine for at most four bodies (12 equations), a real elimination order if scenes grow.
    const live = pool.filter((equation) => open(equation).length);
    let together: { set: Equation[]; ids: string[]; solved: number[] } | null = null;
    for (let size = 2; size <= live.length && !together; size++) for (const set of subsets(live, size)) {
      const ids = [...new Set(set.flatMap(open))];
      if (ids.length !== size) continue;
      const matrix = set.map((equation) => ids.map((id) => equation.parts.filter((part) => part.unknown === id).reduce((total, part) => total + part.k, 0)));
      const solved = solveLinear(matrix, set.map((equation) => -equation.parts.filter((part) => !part.unknown || values.has(part.unknown)).reduce((total, part) => total + part.k * valueOf(part), 0)));
      if (solved) { together = { set, ids, solved }; break; }
    }
    if (!together) return undone();
    const id = prefer(together.ids)[0], unknown = unknowns.get(id)!, value = together.solved[together.ids.indexOf(id)];
    steps.push({ from: `${named(together.set)}, solved together`, bodyIds: [...new Set(together.set.flatMap(({ bodyIds }) => bodyIds))], lines: [...together.set.map(inNumbers), `${unknown.sym} = ${fmt(value)} ${unit(unknown)}`] });
    if (!settle(unknown, value)) return undone();
  }
  // A reference whose own rows do not balance (a rolling body, say) is not one these equations describe: nothing is derived.
  if (!bodies.every(({ rows }) => rows.every(({ balanced }) => balanced))) return undone();
  return { bodies, steps, derived: true, results };
}
