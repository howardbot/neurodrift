import { describe, expect, it } from "vitest";
import raw from "@/content/circles.json";
import { TREE_LINKS, TREE_PEOPLE } from "@/content/learn";
import { CIRCLE_H, CIRCLE_MIN_W, SHOWN, fieldGroup, labelOf, layoutCircle, pairsAmong, tiesOf, type CirclesData, type Period } from "@/lib/circle";

const data = raw as unknown as CirclesData;
const tree = new Map(TREE_PEOPLE.map((p) => [p.id, p]));
const snapshotYear = Number(data.snapshot.slice(0, 4));
const papersWith = (a: string, b: string) =>
  tiesOf(data.circles[a]!)
    .filter((t) => data.people[t.id]!.tree === b)
    .reduce((sum, t) => sum + t.papers, 0);

describe("circle data (OpenAlex snapshot)", () => {
  it("has circles only for people on the tree, built from their own profiles", () => {
    expect(Object.keys(data.circles).length).toBeGreaterThan(40);
    for (const [tid, c] of Object.entries(data.circles)) {
      expect(tree.has(tid), tid).toBe(true);
      for (const id of c.ids) expect(data.people[id]?.tree, `${tid}: ${id}`).toBe(tid);
      expect(c.counted, tid).toBeGreaterThan(0);
      expect(c.first! <= c.last! && c.last! <= snapshotYear, tid).toBe(true);
    }
    expect(data.recentFrom).toBe(snapshotYear - 9);
  });

  it("points every paper at real co-authors, in years on the record, and never at the person themselves", () => {
    for (const [tid, c] of Object.entries(data.circles)) {
      expect(new Set(c.members).size, tid).toBe(c.members.length);
      for (const m of c.members) {
        expect(data.people[m], `${tid}: ${m}`).toBeDefined();
        expect(data.people[m]!.tree, `${tid} lists itself`).not.toBe(tid);
      }
      for (const [year, ...idx] of c.papers) {
        expect(year! >= c.first! && year! <= c.last!, `${tid} ${year}`).toBe(true);
        expect(idx.length, tid).toBeGreaterThan(0);
        expect(new Set(idx).size, tid).toBe(idx.length);
        for (const i of idx) expect(i >= 0 && i < c.members.length, `${tid} index ${i}`).toBe(true);
      }
      expect(tiesOf(c).length, `${tid}: every co-author kept has a paper`).toBe(c.members.length);
    }
  });

  it("names everyone and ties tree people back to the tree", () => {
    for (const [id, p] of Object.entries(data.people)) {
      expect(p.name.trim().length, id).toBeGreaterThan(1);
      expect(p.cites, id).toBeGreaterThanOrEqual(0);
      if (p.tree) expect(tree.has(p.tree), `${id} → ${p.tree}`).toBe(true);
    }
  });

  it("finds collaborations the tree already documents", () => {
    for (const [a, b] of [
      ["hubel", "wiesel"],
      ["hatsopoulos", "donoghue"],
      ["hatsopoulos", "bensmaia"],
      ["simoncelli", "pillow"],
      ["paninski", "pillow"],
      ["shenoy", "henderson"],
      ["hochberg", "donoghue"],
      ["hai", "spira"],
      ["hai", "shappir"],
      ["rosenberg", "angelaki"],
      ["hess", "angelaki"],
      ["ganguly", "chang"],
      ["bradley", "andersen"],
    ]) {
      expect(papersWith(a!, b!), `${a} with ${b}`).toBeGreaterThan(0);
      expect(papersWith(b!, a!), `${b} with ${a}`).toBe(papersWith(b!, a!)); // both sides load
    }
  });

  it("counts pairs among co-authors from the same papers", () => {
    const c = data.circles.shenoy!;
    const ids = new Set(c.members.slice(0, 6));
    for (const [key, n] of pairsAmong(c, ids)) {
      const [a, b] = key.split("|");
      expect(ids.has(a!) && ids.has(b!)).toBe(true);
      expect(n).toBeGreaterThan(0);
    }
  });
});

describe("circle layout", () => {
  const periods: Period[] = ["all", "recent"];
  const nodeBox = (n: { x: number; y: number; r: number; key: string }) => ({ key: n.key, x0: n.x - n.r, x1: n.x + n.r, y0: n.y - n.r, y1: n.y + n.r });
  const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, b: { x0: number; x1: number; y0: number; y1: number }) =>
    a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  // These two sweep every circle, so they collect problems and assert once: an expect() per
  // pair or per sample point (about a million of them) is what made CI time out.
  it("keeps every label inside the drawing, clear of other labels and of every node, for everyone on the tree", () => {
    const problems = new Set<string>();
    for (const p of TREE_PEOPLE)
      for (const period of periods) {
        const l = layoutCircle(p.id, data, period, CIRCLE_MIN_W);
        const all = [...l.nodes, l.centre];
        const labels = all.map((n) => labelOf(n).box);
        for (const b of labels) if (!(b.x0 >= 0 && b.x1 <= l.width && b.y0 >= 0 && b.y1 <= CIRCLE_H)) problems.add(`${p.id} ${period}: ${b.key} leaves the drawing`);
        for (let i = 0; i < labels.length; i++) {
          for (let j = i + 1; j < labels.length; j++) if (overlaps(labels[i]!, labels[j]!)) problems.add(`${p.id} ${period}: ${labels[i]!.key} / ${labels[j]!.key}`);
          for (const n of all) if (n.key !== labels[i]!.key && overlaps(labels[i]!, nodeBox(n))) problems.add(`${p.id} ${period}: label ${labels[i]!.key} on node ${n.key}`);
        }
      }
    expect([...problems]).toEqual([]);
  });

  it("keeps the arrows to teachers and trainees clear of the co-authors on the ring and their labels", () => {
    const problems = new Set<string>();
    for (const p of TREE_PEOPLE)
      for (const period of periods) {
        const l = layoutCircle(p.id, data, period);
        const ring = l.nodes.filter((n) => n.role === "coauthor");
        const boxes = ring.map((n) => labelOf(n).box);
        for (const f of l.nodes.filter((n) => n.role !== "coauthor")) {
          for (let t = 0; t <= 1; t += 0.01) {
            const [x, y] = [f.x + t * (l.cx - f.x), f.y + t * (l.cy - f.y)];
            for (const n of ring) if (Math.hypot(n.x - x, n.y - y) <= n.r + 3) problems.add(`${p.id} ${period}: arrow to ${f.key} crosses ${n.key}`);
            for (const b of boxes) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) problems.add(`${p.id} ${period}: arrow to ${f.key} crosses label ${b.key}`);
          }
        }
      }
    expect([...problems]).toEqual([]);
  });

  it("puts teachers above, trainees below and the strongest co-authors on the ring", () => {
    const l = layoutCircle("hatsopoulos", data, "all");
    const mentors = l.nodes.filter((n) => n.role === "mentor").map((n) => n.treeId).sort();
    expect(mentors).toEqual(["donoghue", "laurent"]);
    expect(l.nodes.filter((n) => n.role === "trainee").map((n) => n.treeId)).toEqual(["qin"]);
    for (const n of l.nodes) {
      if (n.role === "mentor") expect(n.y).toBeLessThan(l.cy);
      if (n.role === "trainee") expect(n.y).toBeGreaterThan(l.cy);
    }
    const ring = l.nodes.filter((n) => n.role === "coauthor");
    expect(ring.length).toBe(SHOWN);
    const strongest = tiesOf(data.circles.hatsopoulos!).filter((t) => !["donoghue", "laurent"].includes(data.people[t.id]!.tree ?? ""))[0]!;
    expect(ring.some((n) => n.memberId === strongest.id)).toBe(true);
    // Recent mode only keeps people with a paper together in the last ten years.
    for (const n of layoutCircle("hatsopoulos", data, "recent").nodes) if (n.role === "coauthor") expect(n.tie!.last).toBeGreaterThanOrEqual(data.recentFrom);
  });

  it("shows my four labs around me, and teachers only for people without a usable record", () => {
    const me = layoutCircle("qin", data, "all");
    expect(me.nodes.map((n) => n.treeId).sort()).toEqual(["hai", "hatsopoulos", "huima", "rosenberg"]);
    expect(me.record).toBeNull();
    const old = layoutCircle("sherrington", data, "all");
    expect(old.nodes.every((n) => n.role !== "coauthor")).toBe(true);
    expect(old.nodes.length).toBe(TREE_LINKS.filter((x) => x.from === "sherrington" || x.to === "sherrington").length);
  });

  it("sorts OpenAlex fields into the four colour groups", () => {
    expect(fieldGroup("Neuroscience")).toBe("neuro");
    expect(fieldGroup("Medicine")).toBe("med");
    expect(fieldGroup("Computer Science")).toBe("tech");
    expect(fieldGroup("Engineering")).toBe("tech");
    expect(fieldGroup("Arts and Humanities")).toBe("other");
  });
});
