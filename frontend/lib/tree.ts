import { TREE_LINKS, TREE_PAPERS, TREE_PEOPLE, type TreeLink, type TreePaper } from "@/content/learn";

// Layout and graph helpers for the academic family timeline (/learn/family-tree): one row per
// person, time running left to right. A mentoring link is drawn from the mentor's row to the
// trainee's, at the year of the degree for a PhD and at the year the training began otherwise;
// a paper joins its authors' rows at the year it was published.

export const YEAR_FROM = 1925;
export const YEAR_TO = 2030;
export const NAME_W = 184;
export const AXIS_H = 28;
export const FOOT_H = 26;
export const LANE_H = 22;
export const HEAD_H = 30;
export const FAMILY_GAP = 6;
/** The plot never gets narrower than this; below it the plot scrolls sideways. */
export const MIN_PLOT_W = 620;
const PAD_L = 14;
const PAD_R = 22;

export const personById = new Map(TREE_PEOPLE.map((p) => [p.id, p]));
const order = new Map(TREE_PEOPLE.map((p, i) => [p.id, i]));

export function mentorsOf(id: string): TreeLink[] {
  return TREE_LINKS.filter((l) => l.to === id);
}

export function traineesOf(id: string): TreeLink[] {
  return TREE_LINKS.filter((l) => l.from === id);
}

export function papersOf(id: string): TreePaper[] {
  return TREE_PAPERS.filter((p) => p.authors.includes(id));
}

/** People who share at least one paper with `id`, each with the papers they share. */
export function coauthorsOf(id: string): Map<string, TreePaper[]> {
  const out = new Map<string, TreePaper[]>();
  for (const paper of papersOf(id))
    for (const a of paper.authors) if (a !== id) out.set(a, [...(out.get(a) ?? []), paper]);
  return out;
}

function walk(start: string, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    for (const n of next(stack.pop()!)) {
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen;
}

/** Everyone a person trained with, and everyone they trained with, and so on. */
export function ancestors(id: string): Set<string> {
  return walk(id, (n) => mentorsOf(n).map((l) => l.from));
}

/** Everyone a person trained, and everyone those people trained, and so on. */
export function descendants(id: string): Set<string> {
  return walk(id, (n) => traineesOf(n).map((l) => l.to));
}

/** Number of mentor generations from a person up to their furthest ancestor on the map. */
export function generationsUp(id: string): number {
  const ms = mentorsOf(id);
  return ms.length ? 1 + Math.max(...ms.map((l) => generationsUp(l.from))) : 0;
}

/** Mentoring links on the chains through a person: up to their ancestors and down to their descendants. */
export function lineageLinks(id: string): Set<TreeLink> {
  const up = ancestors(id);
  const down = descendants(id);
  const out = new Set<TreeLink>();
  for (const l of TREE_LINKS) {
    if ((l.to === id || up.has(l.to)) && up.has(l.from)) out.add(l);
    if ((l.from === id || down.has(l.from)) && down.has(l.to)) out.add(l);
  }
  return out;
}

/** First year a person appears on the map: their first link or paper. */
export function firstYear(id: string): number {
  const years = [...TREE_LINKS.filter((l) => l.from === id || l.to === id).map((l) => l.year), ...papersOf(id).map((p) => p.year)];
  return Math.min(...years);
}

// --- Row layout --------------------------------------------------------------------------

/** The mentor a person is drawn under: a PhD advisor if there is one, else the earliest mentor. */
export function primaryMentor(id: string): string | undefined {
  const links = mentorsOf(id).sort(
    (a, b) => Number(b.kind === "phd") - Number(a.kind === "phd") || a.year - b.year || order.get(a.from)! - order.get(b.from)!,
  );
  return links[0]?.from;
}

export type TreeRow =
  | { kind: "heading"; label: string; y: number; h: number }
  | { kind: "person"; id: string; y: number; h: number; zebra: boolean; familyStart: boolean };

export const ME = "qin";
const MY_LABS = new Set(mentorsOf(ME).map((l) => l.from));

function layout(): { rows: TreeRow[]; height: number } {
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const p of TREE_PEOPLE) {
    if (p.id === ME) continue;
    const m = primaryMentor(p.id);
    if (m) children.set(m, [...(children.get(m) ?? []), p.id]);
    else roots.push(p.id);
  }
  const linkYear = (id: string) => mentorsOf(id).find((l) => l.from === primaryMentor(id))!.year;
  for (const list of children.values()) list.sort((a, b) => linkYear(a) - linkYear(b) || order.get(a)! - order.get(b)!);

  const family = (root: string): string[] => [root, ...(children.get(root) ?? []).flatMap(family)];
  const mine = ancestors(ME);
  const byFirst = (a: string, b: string) => firstYear(a) - firstYear(b) || order.get(a)! - order.get(b)!;
  const myRoots = roots.filter((r) => mine.has(r)).sort(byFirst);
  const otherRoots = roots.filter((r) => !mine.has(r)).sort(byFirst);

  const rows: TreeRow[] = [];
  let y = AXIS_H;
  let zebra = false;
  const heading = (label: string) => {
    rows.push({ kind: "heading", label, y, h: HEAD_H });
    y += HEAD_H;
  };
  const block = (rootIds: string[]) => {
    rootIds.forEach((root, i) => {
      if (i > 0) y += FAMILY_GAP;
      family(root).forEach((id, j) => {
        rows.push({ kind: "person", id, y, h: LANE_H, zebra, familyStart: j === 0 });
        zebra = !zebra;
        y += LANE_H;
      });
    });
  };
  heading("My branch: four labs and the people who trained them");
  block(myRoots);
  rows.push({ kind: "person", id: ME, y, h: LANE_H, zebra, familyStart: true });
  y += LANE_H;
  zebra = false;
  heading("The wider family");
  block(otherRoots);
  return { rows, height: y + FOOT_H };
}

export const TREE_LAYOUT = layout();

/** Vertical centre of a person's row. */
export const rowY = new Map(
  TREE_LAYOUT.rows.flatMap((r) => (r.kind === "person" ? [[r.id, r.y + r.h / 2] as const] : [])),
);

export function isMyLab(id: string): boolean {
  return MY_LABS.has(id);
}

// --- Time axis ---------------------------------------------------------------------------

export function xOf(year: number, width: number): number {
  return PAD_L + ((year - YEAR_FROM) / (YEAR_TO - YEAR_FROM)) * (width - PAD_L - PAD_R);
}

export const DECADES = Array.from({ length: Math.floor((YEAR_TO - YEAR_FROM) / 10) + 1 }, (_, i) => Math.ceil(YEAR_FROM / 10) * 10 + i * 10).filter(
  (y) => y <= YEAR_TO,
);

/**
 * Small sideways nudges (px) for links and papers that fall in the same year, so their
 * vertical lines sit side by side instead of on top of each other.
 */
export const eventNudge: Map<TreeLink | TreePaper, number> = (() => {
  const byYear = new Map<number, (TreeLink | TreePaper)[]>();
  for (const e of [...TREE_LINKS, ...TREE_PAPERS]) byYear.set(e.year, [...(byYear.get(e.year) ?? []), e]);
  const out = new Map<TreeLink | TreePaper, number>();
  for (const list of byYear.values()) list.forEach((e, i) => out.set(e, (i - (list.length - 1) / 2) * 5));
  return out;
})();

// --- Connections -------------------------------------------------------------------------

export interface PathStep {
  from: string;
  to: string;
  kind: "mentor" | "trainee" | "paper";
  link?: TreeLink;
  paper?: TreePaper;
}

/**
 * Shortest chain between two people, through mentoring links and (slightly less preferred)
 * shared papers. Returns null when this slice of the map does not connect them.
 */
export function connection(a: string, b: string): PathStep[] | null {
  if (a === b) return [];
  type Edge = { to: string; w: number; step: PathStep };
  const adj = new Map<string, Edge[]>();
  const add = (x: string, e: Edge) => adj.set(x, [...(adj.get(x) ?? []), e]);
  for (const l of TREE_LINKS) {
    add(l.from, { to: l.to, w: 1, step: { from: l.from, to: l.to, kind: "trainee", link: l } });
    add(l.to, { to: l.from, w: 1, step: { from: l.to, to: l.from, kind: "mentor", link: l } });
  }
  for (const p of TREE_PAPERS)
    for (const x of p.authors) for (const y of p.authors) if (x !== y) add(x, { to: y, w: 1.25, step: { from: x, to: y, kind: "paper", paper: p } });
  // Dijkstra on a few dozen nodes: a linear scan for the closest is plenty.
  const dist = new Map<string, number>([[a, 0]]);
  const prev = new Map<string, PathStep>();
  const done = new Set<string>();
  while (true) {
    let cur: string | null = null;
    for (const [n, d] of dist) if (!done.has(n) && (cur === null || d < dist.get(cur)!)) cur = n;
    if (cur === null) return null;
    if (cur === b) break;
    done.add(cur);
    for (const e of adj.get(cur) ?? []) {
      const d = dist.get(cur)! + e.w;
      if (d < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, d);
        prev.set(e.to, e.step);
      }
    }
  }
  const steps: PathStep[] = [];
  for (let n = b; n !== a; ) {
    const s = prev.get(n)!;
    steps.unshift(s);
    n = s.from;
  }
  return steps;
}
