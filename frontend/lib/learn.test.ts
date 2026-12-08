import { describe, expect, it } from "vitest";
import { BCI_CHECKED, BCI_DEPTHS, BCI_LANDSCAPE, BCI_SITES, BCI_STAGES } from "@/content/bciToday";
import { AREA_GROUPS, BRAIN_AREAS, ELECTRODES, GUIDE_GROUPS, GUIDES, SPECIES, TREE_LINKS, TREE_PAPERS, TREE_PEOPLE } from "@/content/learn";
import { RESEARCH } from "@/content/research";
import { ME, NAME_W, TREE_LAYOUT, YEAR_FROM, YEAR_TO, ancestors, coauthorsOf, connection, generationsUp, lineageLinks, mentorsOf, primaryMentor } from "@/lib/tree";

describe("field guide content", () => {
  it("has unique guide slugs", () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length);
  });

  it("links brain areas only to research pages that exist", () => {
    const slugs = new Set(RESEARCH.map((r) => r.slug));
    for (const a of BRAIN_AREAS) for (const p of a.projects) expect(slugs.has(p), `${a.id} → ${p}`).toBe(true);
  });

  it("keeps area labels inside the map", () => {
    for (const a of BRAIN_AREAS) {
      expect(a.label[0], a.id).toBeGreaterThan(0);
      expect(a.label[0], a.id).toBeLessThan(600);
      expect(a.label[1], a.id).toBeGreaterThan(0);
      expect(a.label[1], a.id).toBeLessThan(410);
    }
  });

  it("puts every brain area in a group, and every group to use", () => {
    expect(new Set(BRAIN_AREAS.map((a) => a.id)).size).toBe(BRAIN_AREAS.length);
    for (const a of BRAIN_AREAS) expect(AREA_GROUPS, a.id).toContain(a.group);
    for (const g of AREA_GROUPS) expect(BRAIN_AREAS.some((a) => a.group === g), g).toBe(true);
  });

  it("places each BCI program at a real area, with sources and a marker on the map", () => {
    const areas = new Set(BRAIN_AREAS.map((a) => a.id));
    const landscape = new Set(BCI_LANDSCAPE.map((e) => e.id));
    expect(new Set(BCI_SITES.map((s) => s.id)).size).toBe(BCI_SITES.length);
    for (const s of BCI_SITES) {
      expect(areas.has(s.area), s.id).toBe(true);
      if (s.landscape) expect(landscape.has(s.landscape), s.id).toBe(true);
      expect(s.sources.length, s.id).toBeGreaterThan(0);
      for (const src of s.sources) expect(src.url, s.id).toMatch(/^https:\/\//);
      expect(s.at[0], s.id).toBeGreaterThan(0);
      expect(s.at[0], s.id).toBeLessThan(600);
      expect(s.at[1], s.id).toBeGreaterThan(0);
      expect(s.at[1], s.id).toBeLessThan(410);
    }
  });

  it("orders species from largest to smallest brain", () => {
    const grams = SPECIES.map((s) => s.grams);
    expect(grams).toEqual([...grams].sort((a, b) => b - a));
  });

  it("orders electrodes from outside the head to inside a cell", () => {
    const crowd = ELECTRODES.map((e) => e.crowd);
    expect(crowd[0]).toBe(1);
    expect(crowd[crowd.length - 1]).toBe(0);
  });
});

describe("family tree", () => {
  const people = new Map(TREE_PEOPLE.map((p) => [p.id, p]));

  it("links and papers join people on the map, at years on the time axis", () => {
    expect(people.size).toBe(TREE_PEOPLE.length);
    for (const l of TREE_LINKS) {
      expect(people.has(l.from) && people.has(l.to), `${l.from}→${l.to}`).toBe(true);
      expect(l.year >= YEAR_FROM && l.year <= YEAR_TO, `${l.from}→${l.to} ${l.year}`).toBe(true);
      if (l.source) expect(l.source.startsWith("https://"), l.source).toBe(true);
    }
    expect(new Set(TREE_LINKS.map((l) => `${l.from}→${l.to}`)).size).toBe(TREE_LINKS.length);
    expect(new Set(TREE_PAPERS.map((p) => p.id)).size).toBe(TREE_PAPERS.length);
    for (const p of TREE_PAPERS) {
      expect(p.authors.length, p.id).toBeGreaterThanOrEqual(2);
      expect(new Set(p.authors).size, p.id).toBe(p.authors.length);
      for (const a of p.authors) expect(people.has(a), `${p.id}: ${a}`).toBe(true);
      expect(p.url.startsWith("https://doi.org/10."), p.id).toBe(true);
      expect(p.year >= YEAR_FROM && p.year <= YEAR_TO, p.id).toBe(true);
      // The caption promises every paper joins at least two authors who did not train each other.
      const trained = (a: string, b: string) => TREE_LINKS.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
      const peers = p.authors.some((a, i) => p.authors.slice(i + 1).some((b) => !trained(a, b)));
      expect(peers, `${p.id} only joins mentors with their trainees`).toBe(true);
    }
  });

  it("gives everyone a mentor, a trainee or a paper, and nobody trains themselves or before their own training", () => {
    for (const p of TREE_PEOPLE) {
      const related = TREE_LINKS.some((l) => l.from === p.id || l.to === p.id) || TREE_PAPERS.some((x) => x.authors.includes(p.id));
      expect(related, p.id).toBe(true);
    }
    for (const l of TREE_LINKS) {
      expect(l.from).not.toBe(l.to);
      // A mentor cannot be trained by their own trainee (no cycles).
      expect(ancestors(l.from).has(l.to), `${l.from}→${l.to}`).toBe(false);
      const ownTraining = mentorsOf(l.from).map((m) => m.year);
      if (ownTraining.length) expect(l.year, `${l.from}→${l.to}`).toBeGreaterThanOrEqual(Math.min(...ownTraining));
    }
  });

  it("puts every person in one row, names fitting their column, my branch first", () => {
    const rows = TREE_LAYOUT.rows.flatMap((r) => (r.kind === "person" ? [r] : []));
    expect(rows.map((r) => r.id).sort()).toEqual(TREE_PEOPLE.map((p) => p.id).sort());
    for (let i = 1; i < TREE_LAYOUT.rows.length; i++) expect(TREE_LAYOUT.rows[i]!.y).toBeGreaterThanOrEqual(TREE_LAYOUT.rows[i - 1]!.y + TREE_LAYOUT.rows[i - 1]!.h);
    // 12.5px system text averages about 6.3px a character; allow 6.6 plus padding and a prize star.
    // (The browser check in the PR measures the real widths.)
    for (const p of TREE_PEOPLE) expect(p.name.length * 6.6 + 28, p.name).toBeLessThanOrEqual(NAME_W);
    const order = rows.map((r) => r.id);
    const myBranch = [...ancestors(ME)];
    const lastOfMine = Math.max(...myBranch.map((id) => order.indexOf(id)));
    expect(order.indexOf(ME)).toBe(lastOfMine + 1);
    // Each trainee is drawn after the mentor they are placed under.
    for (const p of TREE_PEOPLE) {
      const m = primaryMentor(p.id);
      if (m && p.id !== ME) expect(order.indexOf(m), p.id).toBeLessThan(order.indexOf(p.id));
    }
  });

  it("connects me to my four labs and their teachers", () => {
    expect(mentorsOf(ME).map((l) => l.from).sort()).toEqual(["hai", "hatsopoulos", "huima", "rosenberg"]);
    const mine = ancestors(ME);
    for (const id of ["donoghue", "laurent", "bradley", "angelaki", "spira", "shappir", "jasanoff", "ebner", "burrows", "henn", "hess"]) expect(mine.has(id), id).toBe(true);
    expect(generationsUp(ME)).toBe(3);
    expect([...lineageLinks(ME)].every((l) => mine.has(l.from) && (mine.has(l.to) || l.to === ME))).toBe(true);
    expect([...coauthorsOf("hatsopoulos").keys()].sort()).toEqual(["bensmaia", "donoghue", "paninski"]);
  });

  it("finds chains between branches through mentors and shared papers", () => {
    const check = (a: string, b: string) => {
      const path = connection(a, b)!;
      expect(path, `${a}→${b}`).not.toBeNull();
      expect(path[0]!.from).toBe(a);
      expect(path.at(-1)!.to).toBe(b);
      for (let i = 1; i < path.length; i++) expect(path[i]!.from).toBe(path[i - 1]!.to);
      for (const s of path) expect(Boolean(s.link) !== Boolean(s.paper)).toBe(true);
      return path;
    };
    check(ME, "hubel");
    // Papers join branches that no mentoring link does.
    expect(check(ME, "nicolelis").some((s) => s.paper)).toBe(true);
    expect(connection(ME, ME)).toEqual([]);
  });
});

describe("field guide index", () => {
  it("puts every guide in a known group and features three on the home page", () => {
    const groups = new Set(GUIDE_GROUPS.map((g) => g.id));
    for (const g of GUIDES) expect(groups.has(g.group), g.slug).toBe(true);
    expect(GUIDES.filter((g) => g.featured).length).toBe(3);
  });
});

describe("BCIs today", () => {
  it("dates the page and sources every entry", () => {
    expect(Number.isNaN(Date.parse(BCI_CHECKED))).toBe(false);
    const depths = new Set(BCI_DEPTHS.map((d) => d.id));
    const stages = new Set(BCI_STAGES.map((s) => s.id));
    for (const e of BCI_LANDSCAPE) {
      expect(depths.has(e.depth) && stages.has(e.stage), e.id).toBe(true);
      expect(e.sources.length, e.id).toBeGreaterThan(0);
      for (const s of e.sources) expect(s.url.startsWith("https://"), s.url).toBe(true);
    }
    expect(new Set(BCI_LANDSCAPE.map((e) => e.id)).size).toBe(BCI_LANDSCAPE.length);
  });
});
