import { TREE_LINKS, TREE_PEOPLE, type TreeLink } from "@/content/learn";

// The Circle view of the family tree: one person in the middle, the people they wrote the most
// papers with around them, their teachers above and their trainees below. Co-authorship comes
// from an OpenAlex snapshot (content/circles.json, made by scripts/make-circles.py); teachers
// and trainees come from the hand-checked tree. Everything here is pure so it can be tested
// without the data file, which only the Circle view loads.

export interface CirclePerson {
  name: string;
  inst: string;
  cites: number;
  field: string;
  tree?: string;
}

export interface CircleRecord {
  ids: string[];
  counted: number;
  skipped: number;
  first: number | null;
  last: number | null;
  members: string[];
  /** One row per paper: its year, then the indices (into members) of the co-authors on it. */
  papers: number[][];
}

export interface CirclesData {
  source: string;
  snapshot: string;
  recentFrom: number;
  rules: { types: string[]; maxAuthors: number; minPapers: number; top: number };
  people: Record<string, CirclePerson>;
  circles: Record<string, CircleRecord>;
}

export type Period = "all" | "recent";
export type FieldGroup = "neuro" | "med" | "tech" | "other";

// Each person's colour group, from the field OpenAlex gives their research. Three hues and gray:
// four hues cannot all be told apart pairwise with colour-blindness (the colours are in CircleView).
export const FIELD_GROUPS: { id: FieldGroup; label: string }[] = [
  { id: "neuro", label: "Neuroscience" },
  { id: "med", label: "Medicine" },
  { id: "tech", label: "Engineering & computing" },
  { id: "other", label: "Other fields" },
];

const GROUP_OF: Record<string, FieldGroup> = {
  Neuroscience: "neuro",
  Psychology: "neuro",
  Medicine: "med",
  "Health Professions": "med",
  Nursing: "med",
  Dentistry: "med",
  "Pharmacology, Toxicology and Pharmaceutics": "med",
  "Immunology and Microbiology": "med",
  Engineering: "tech",
  "Computer Science": "tech",
  Mathematics: "tech",
  "Physics and Astronomy": "tech",
  "Materials Science": "tech",
  "Decision Sciences": "tech",
  Energy: "tech",
  "Chemical Engineering": "tech",
};

export const fieldGroup = (field: string): FieldGroup => GROUP_OF[field] ?? "other";

const treePerson = new Map(TREE_PEOPLE.map((p) => [p.id, p]));

const SHORT: [RegExp, string][] = [
  [/^Mortimer B\. Zuckerman Mind Brain Behavior Institute$/, "Columbia (Zuckerman Institute)"],
  [/^Columbia University Irving Medical Center$/, "Columbia University"],
  [/^Massachusetts Institute of Technology$/, "MIT"],
  [/^MIT Computer Science and Artificial Intelligence Laboratory$/, "MIT CSAIL"],
  [/^California Institute of Technology$/, "Caltech"],
  [/^University College London$/, "UCL"],
  [/^Gatsby Computational Neuroscience Unit$/, "Gatsby Unit, UCL"],
  [/^Howard Hughes Medical Institute$/, "HHMI"],
  [/^United States Department of Veterans Affairs$/, "US Veterans Affairs"],
  [/^University of California, /, "UC "],
  [/^University of California /, "UC "],
  [/^University of Wisconsin–Madison$/, "UW–Madison"],
  [/^Max Planck Institute (for|of) /, "MPI $1 "],
  [/^Hebrew University of Jerusalem$/, "Hebrew University"],
];

/** A short, readable place for a label: the tree's own wording for people on the tree. */
export function placeOf(p: CirclePerson | undefined, treeId?: string): string {
  const t = treeId ? treePerson.get(treeId) : undefined;
  let s = t ? t.where.split(/,? then /).at(-1)! : (p?.inst ?? "");
  for (const [re, to] of SHORT) s = s.replace(re, to);
  return s;
}

export function nameOf(id: string, data: CirclesData | null): string {
  const p = data?.people[id];
  if (p?.tree) return treePerson.get(p.tree)?.name ?? p.name;
  return p?.name ?? id;
}

const profiles = new WeakMap<CirclesData, Map<string, { id: string; p: CirclePerson }>>();

/** A tree person's OpenAlex profile (the most-cited one, if OpenAlex split them). */
export function profileOf(treeId: string, data: CirclesData | null): { id: string; p: CirclePerson } | null {
  if (!data) return null;
  let byTree = profiles.get(data);
  if (!byTree) {
    byTree = new Map();
    for (const [id, p] of Object.entries(data.people)) {
      const seen = p.tree ? byTree.get(p.tree) : undefined;
      if (p.tree && (!seen || p.cites > seen.p.cites)) byTree.set(p.tree, { id, p });
    }
    profiles.set(data, byTree);
  }
  return byTree.get(treeId) ?? null;
}

export interface Tie {
  id: string;
  papers: number;
  first: number;
  last: number;
}

/** Papers written with each co-author, from the year `from` on, strongest first. */
export function tiesOf(rec: CircleRecord, from = -Infinity): Tie[] {
  const ties = new Map<number, Tie>();
  for (const [year, ...idx] of rec.papers) {
    if (year! < from) continue;
    for (const i of idx) {
      const t = ties.get(i) ?? { id: rec.members[i]!, papers: 0, first: year!, last: year! };
      t.papers += 1;
      t.first = Math.min(t.first, year!);
      t.last = Math.max(t.last, year!);
      ties.set(i, t);
    }
  }
  return [...ties.values()].sort((a, b) => b.papers - a.papers || b.last - a.last || a.id.localeCompare(b.id));
}

/** How many of the person's papers each pair of the given co-authors shares. */
export function pairsAmong(rec: CircleRecord, ids: Set<string>, from = -Infinity): Map<string, number> {
  const pairs = new Map<string, number>();
  for (const [year, ...idx] of rec.papers) {
    if (year! < from) continue;
    const here = idx.map((i) => rec.members[i]!).filter((id) => ids.has(id));
    for (let a = 0; a < here.length; a++)
      for (let b = a + 1; b < here.length; b++) {
        const key = [here[a]!, here[b]!].sort().join("|");
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
  }
  return pairs;
}

// Geometry, in SVG pixels. Co-authors sit on the left and right of a ring so their labels can
// run sideways without colliding; teachers sit in a row above, trainees in a row below.
export const CIRCLE_H = 640;
export const CIRCLE_MIN_W = 820; // ring radius, gap and the widest clipped label on each side
export const RING_R = 212;
const FAMILY_GAP = 42; // rows of teachers and trainees, beyond the ring
const FAMILY_STEP = 150; // at least; wider when the labels need it
const MAX_STEP = (12.5 * Math.PI) / 180;
const MAX_SPREAD = (50 * Math.PI) / 180; // leaves room above and below for the arrows to teachers and trainees
export const SHOWN = 20; // co-authors on the ring
const NAME_PX = 6.4; // average glyph width of a 12px label, as in the timeline's name column
const PLACE_PX = 5.5; // 10.5px place line
const MAX_PLACE = 30;

export type Role = "centre" | "mentor" | "trainee" | "coauthor";

export interface CircleNode {
  key: string;
  role: Role;
  treeId?: string;
  openalexId?: string;
  /** This person's ID among the circle's co-authors, if they wrote papers with the centre. */
  memberId?: string;
  name: string;
  place: string;
  group: FieldGroup;
  cites: number | null;
  tie: Tie | null;
  link?: TreeLink;
  x: number;
  y: number;
  r: number;
  side: "left" | "right" | "above" | "below" | "centre";
  recent: boolean;
}

export interface CircleLayout {
  width: number;
  cx: number;
  cy: number;
  centre: CircleNode;
  nodes: CircleNode[];
  maxPapers: number;
  record: CircleRecord | null;
  hidden: number; // co-authors in the period beyond the ones drawn
}

export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const labelWidth = (n: { name: string; place: string }) => Math.max(clip(n.name, 28).length * NAME_PX, clip(n.place, MAX_PLACE).length * PLACE_PX);

/** Node radius from citations: area grows with the count, capped so giants stay readable. */
export const radiusFor = (cites: number | null) => (cites === null ? 5 : 4 + 9 * Math.sqrt(Math.min(cites, 100_000) / 100_000));

/** Edge width from papers written together, relative to this person's strongest tie. */
export const widthFor = (papers: number, max: number) => (papers <= 0 ? 1.25 : 0.75 + 3.75 * Math.sqrt(papers / Math.max(max, 1)));

function spread(n: number): number[] {
  if (n <= 1) return [0];
  const step = Math.min(MAX_STEP, (2 * MAX_SPREAD) / (n - 1));
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * step);
}

export function layoutCircle(centreId: string, data: CirclesData | null, period: Period, width = CIRCLE_MIN_W): CircleLayout {
  const w = Math.max(CIRCLE_MIN_W, width);
  const cx = w / 2;
  const cy = CIRCLE_H / 2;
  const record = data?.circles[centreId] ?? null;
  const from = period === "recent" && data ? data.recentFrom : -Infinity;
  const ties = record ? tiesOf(record, from) : [];
  const allTies = record ? new Map(tiesOf(record).map((t) => [t.id, t])) : new Map<string, Tie>();
  const tieByTree = new Map<string, Tie>();
  for (const t of ties) {
    const tid = data!.people[t.id]?.tree;
    if (tid) tieByTree.set(tid, t);
  }
  const personFor = (treeId: string) => profileOf(treeId, data);
  const recentFrom = data?.recentFrom ?? Infinity;

  const centreInfo = personFor(centreId);
  const centre: CircleNode = {
    key: `tree:${centreId}`,
    role: "centre",
    treeId: centreId,
    openalexId: centreInfo?.id,
    name: centreId === "qin" ? "Qin Liu (me)" : (treePerson.get(centreId)?.name ?? centreId),
    place: placeOf(centreInfo?.p, centreId),
    group: centreInfo ? fieldGroup(centreInfo.p.field) : "neuro",
    cites: centreInfo?.p.cites ?? null,
    tie: null,
    x: cx,
    y: cy,
    r: 18,
    side: "centre",
    recent: true,
  };

  const family = (links: TreeLink[], role: "mentor" | "trainee") => {
    const row = links.map((l, i): CircleNode => {
      const id = role === "mentor" ? l.from : l.to;
      const info = personFor(id);
      const tie = tieByTree.get(id) ?? null;
      return {
        key: `tree:${id}`,
        role,
        treeId: id,
        openalexId: info?.id,
        name: id === "qin" ? "Qin Liu (me)" : treePerson.get(id)!.name,
        place: placeOf(info?.p, id),
        group: info ? fieldGroup(info.p.field) : "other",
        cites: info?.p.cites ?? null,
        tie,
        memberId: tie?.id,
        link: l,
        x: i,
        y: role === "mentor" ? cy - RING_R - FAMILY_GAP : cy + RING_R + FAMILY_GAP,
        r: radiusFor(info?.p.cites ?? null),
        side: role === "mentor" ? "above" : "below",
        recent: tie ? tie.last >= recentFrom : true,
      };
    });
    // Space the row by its labels, then centre it.
    const xs = [0];
    for (let i = 1; i < row.length; i++) xs.push(xs[i - 1]! + Math.max(FAMILY_STEP, (labelWidth(row[i - 1]!) + labelWidth(row[i]!)) / 2 + 16));
    const mid = (xs.at(-1) ?? 0) / 2;
    row.forEach((n, i) => (n.x = cx + xs[i]! - mid));
    return row;
  };
  const mentors = family(
    TREE_LINKS.filter((l) => l.to === centreId),
    "mentor",
  );
  const trainees = family(
    TREE_LINKS.filter((l) => l.from === centreId),
    "trainee",
  );
  const inFamily = new Set([...mentors, ...trainees].map((n) => n.treeId));

  const ring = ties.filter((t) => !inFamily.has(data!.people[t.id]?.tree));
  const shown = ring.slice(0, SHOWN);
  const right = shown.slice(0, Math.ceil(shown.length / 2));
  const left = shown.slice(right.length);
  const place = (list: Tie[], side: "left" | "right") => {
    const angles = spread(list.length);
    return list.map((t, i): CircleNode => {
      const p = data!.people[t.id]!;
      const a = side === "right" ? angles[i]! : Math.PI - angles[i]!;
      const whole = allTies.get(t.id) ?? t;
      return {
        key: t.id,
        role: "coauthor",
        treeId: p.tree,
        openalexId: t.id,
        name: nameOf(t.id, data),
        place: placeOf(p, p.tree),
        group: fieldGroup(p.field),
        cites: p.cites,
        tie: t,
        memberId: t.id,
        x: cx + RING_R * Math.cos(a),
        y: cy + RING_R * Math.sin(a),
        r: radiusFor(p.cites),
        side,
        recent: whole.last >= recentFrom,
      };
    });
  };
  // Strongest at the top right, reading down the right side and then down the left.
  const nodes = [...mentors, ...trainees, ...place(right, "right"), ...place(left, "left")];
  const maxPapers = Math.max(1, ...nodes.map((n) => n.tie?.papers ?? 0));
  return { width: w, cx, cy, centre, nodes, maxPapers, record, hidden: Math.max(0, ring.length - shown.length) };
}

export interface LabelBox {
  key: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Where each node's two-line label goes, as drawn by the Circle view. */
export function labelOf(n: CircleNode): { x: number; y: number; anchor: "start" | "end" | "middle"; name: string; place: string; box: LabelBox } {
  const name = clip(n.name, 28);
  const place = clip(n.place, MAX_PLACE);
  const wide = labelWidth(n);
  const gap = n.r + 6;
  let x = n.x;
  let y = n.y;
  let anchor: "start" | "end" | "middle" = "middle";
  if (n.side === "right") {
    x += gap;
    anchor = "start";
  } else if (n.side === "left") {
    x -= gap;
    anchor = "end";
  } else if (n.side === "above") {
    y -= gap + 16;
  } else if (n.side === "below" || n.side === "centre") {
    y += gap + 12;
  }
  // The name sits on y - 2 and the place line on y + 11 for side labels; above/below labels
  // put the name on y and the place on y + 13.
  const top = n.side === "right" || n.side === "left" ? y - 12 : y - 11;
  const bottom = n.side === "right" || n.side === "left" ? y + 14 : y + 16;
  const x0 = anchor === "start" ? x : anchor === "end" ? x - wide : x - wide / 2;
  return { x, y, anchor, name, place, box: { key: n.key, x0, x1: x0 + wide, y0: top, y1: bottom } };
}
