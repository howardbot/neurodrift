"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { TREE_LINK_LABEL, TREE_LINKS, TREE_PAPERS, TREE_PEOPLE, TREE_THEMES, type TreeLink, type TreePaper, type TreePerson } from "@/content/learn";
import {
  AXIS_H,
  DECADES,
  FOOT_H,
  ME,
  MIN_PLOT_W,
  NAME_W,
  TREE_LAYOUT,
  ancestors,
  connection,
  descendants,
  eventNudge,
  generationsUp,
  isMyLab,
  lineageLinks,
  mentorsOf,
  papersOf,
  personById,
  rowY,
  traineesOf,
  xOf,
  type PathStep,
} from "@/lib/tree";
import type { Period } from "@/lib/circle";

// The Circle view and its co-authorship data load only when someone opens it.
const CircleView = dynamic(() => import("@/components/learn/CircleView"), {
  ssr: false,
  loading: () => <p className="px-3 py-24 text-center text-sm text-zinc-500">Loading the circle…</p>,
});

// Academic family timeline: one row per person, time left to right. Mentoring links are
// arrows from mentor to trainee at the year of the degree for a PhD, otherwise when the training
// began (solid PhD, dashed postdoc, dotted research training); co-authored papers are orange lines joining their authors'
// rows (◆) at the year of publication. Clicking a name lights up that person's lineage
// (accent) and the papers they wrote (orange); everything else steps back to grey.

const DASH: Record<TreeLink["kind"], string | undefined> = { phd: undefined, postdoc: "5 3", research: "1.5 3" };
const nameOf = (id: string) => personById.get(id)!.name;
const surname = (name: string) => name.split(" ").at(-1)!;
const byName = [...TREE_PEOPLE].sort((a, b) => (a.id === ME ? -1 : b.id === ME ? 1 : surname(a.name).localeCompare(surname(b.name))));

type Hover = { kind: "person"; id: string } | { kind: "link"; link: TreeLink } | { kind: "paper"; paper: TreePaper };

function usePlotWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.max(MIN_PLOT_W, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function linkLine(l: TreeLink): string {
  return `${nameOf(l.from)} → ${nameOf(l.to)} · ${TREE_LINK_LABEL[l.kind]}, ${l.approx ? "around " : ""}${l.when}`;
}

function Readout({ hover, selected, chain }: { hover: Hover | null; selected: string; chain: [string, string] | null }) {
  let body: ReactNode;
  if (!hover && chain) {
    body = (
      <span className="text-zinc-600 dark:text-zinc-400">
        Showing the shortest chain between <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{nameOf(chain[0])}</strong> and{" "}
        <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{nameOf(chain[1])}</strong>. Click any name to go back to one person.
      </span>
    );
  } else if (!hover) {
    body = (
      <span className="text-zinc-600 dark:text-zinc-400">
        Showing <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{nameOf(selected)}</strong>: their teachers, their trainees and the
        papers they wrote. Point at an arrow or a ◆ for details; click a name to follow someone else.
      </span>
    );
  } else if (hover.kind === "person") {
    const p = personById.get(hover.id)!;
    body = (
      <span>
        <strong className="font-semibold">{p.name}</strong> <span className="text-zinc-600 dark:text-zinc-400">· {p.where}</span>
      </span>
    );
  } else if (hover.kind === "link") {
    body = <span className="text-zinc-800 dark:text-zinc-200">{linkLine(hover.link)}</span>;
  } else {
    const p = hover.paper;
    body = (
      <span className="text-zinc-800 dark:text-zinc-200">
        <strong className="font-semibold">{p.byline}</strong> ({p.year}) · “{p.title}” · <em>{p.venue}</em>
      </span>
    );
  }
  return (
    <div className="min-h-[2.75rem] border-b border-zinc-200 px-3 py-2 text-[13px] leading-snug dark:border-zinc-800" aria-live="polite">
      {body}
    </div>
  );
}

function Legend() {
  const line = (dash?: string) => (
    <svg width="26" height="10" aria-hidden="true">
      <line x1="1" y1="5" x2="19" y2="5" strokeWidth="1.6" strokeDasharray={dash} className="stroke-zinc-500 dark:stroke-zinc-400" />
      <path d="M19 1.5 L25 5 L19 8.5 Z" className="fill-zinc-500 dark:fill-zinc-400" />
    </svg>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-xs text-zinc-600 dark:text-zinc-400">
      <span className="flex items-center gap-1.5">{line()} PhD</span>
      <span className="flex items-center gap-1.5">{line(DASH.postdoc)} Postdoc</span>
      <span className="flex items-center gap-1.5">{line(DASH.research)} Research training</span>
      <span className="flex items-center gap-1.5">
        <svg width="26" height="12" aria-hidden="true">
          <line x1="4" y1="6" x2="22" y2="6" strokeWidth="1.6" className="stroke-orange-600" />
          <path d="M4 2 L8 6 L4 10 L0 6 Z M22 2 L26 6 L22 10 L18 6 Z" className="fill-orange-600" />
        </svg>
        Paper written together (◆ alone: point at it to see with whom)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="text-amber-600 dark:text-amber-400" aria-hidden="true">★</span> Nobel or major prize
      </span>
    </div>
  );
}

function PersonLink({ id, onSelect }: { id: string; onSelect: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onSelect(id)} className="font-medium text-accent-600 hover:underline dark:text-accent-300">
      {nameOf(id)}
    </button>
  );
}

function SourceLink({ href }: { href?: string }) {
  if (!href) return null;
  return (
    <>
      {" "}
      ·{" "}
      <a href={href} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-2 hover:text-accent-600 dark:decoration-zinc-600">
        source
      </a>
    </>
  );
}

function Relations({ person, onSelect }: { person: TreePerson; onSelect: (id: string) => void }) {
  const mentors = mentorsOf(person.id);
  const trainees = traineesOf(person.id);
  const papers = papersOf(person.id);
  const label = "text-[11px] uppercase tracking-wider text-zinc-500";
  return (
    <dl className="space-y-2.5 text-sm">
      {mentors.length > 0 && (
        <div>
          <dt className={label}>Trained with</dt>
          <dd className="mt-1 space-y-0.5">
            {mentors.map((l) => (
              <div key={l.from}>
                <PersonLink id={l.from} onSelect={onSelect} />{" "}
                <span className="text-zinc-600 dark:text-zinc-400">
                  · {TREE_LINK_LABEL[l.kind]}, {l.when}
                  <SourceLink href={l.source} />
                </span>
              </div>
            ))}
          </dd>
        </div>
      )}
      {trainees.length > 0 && (
        <div>
          <dt className={label}>Trained, on this map</dt>
          <dd className="mt-1 space-y-0.5">
            {trainees.map((l) => (
              <div key={l.to}>
                <PersonLink id={l.to} onSelect={onSelect} />{" "}
                <span className="text-zinc-600 dark:text-zinc-400">
                  · {TREE_LINK_LABEL[l.kind]}, {l.when}
                  <SourceLink href={l.source} />
                </span>
              </div>
            ))}
          </dd>
        </div>
      )}
      {papers.length > 0 && (
        <div>
          <dt className={label}>Published with</dt>
          <dd className="mt-1 space-y-1.5">
            {papers.map((p) => (
              <div key={p.id}>
                {p.authors
                  .filter((a) => a !== person.id)
                  .map((a, i) => (
                    <span key={a}>
                      {i > 0 && ", "}
                      <PersonLink id={a} onSelect={onSelect} />
                    </span>
                  ))}{" "}
                <span className="text-zinc-600 dark:text-zinc-400">
                  ·{" "}
                  <a href={p.url} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-2 hover:text-accent-600 dark:decoration-zinc-600">
                    {p.title}
                  </a>{" "}
                  ({p.venue}, {p.year})
                </span>
              </div>
            ))}
          </dd>
        </div>
      )}
      {mentors.length === 0 && person.id !== ME && <p className="text-xs text-zinc-500">Their own mentors are off this map.</p>}
    </dl>
  );
}

function PersonCard({ person, onSelect }: { person: TreePerson; onSelect: (id: string) => void }) {
  const themeLabel = TREE_THEMES.find((t) => t.id === person.theme)?.label;
  return (
    <div className="rounded-md border border-zinc-200 p-4 dark:border-zinc-800" aria-live="polite">
      <div key={person.id} className="animate-fade-up space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">{person.name}</h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {person.where}
              {person.life && <> · {person.life}</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {themeLabel && (
              <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">{themeLabel}</span>
            )}
            {isMyLab(person.id) && (
              <span className="rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-medium text-accent-700 dark:bg-accent-500/15 dark:text-accent-200">One of my labs</span>
            )}
            {person.honour && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">{person.honour}</span>
            )}
          </div>
        </div>
        <p className="text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300">{person.knownFor}</p>
        {person.id === ME && (
          <p className="rounded-md border-l-4 border-accent-500/50 bg-accent-50/60 px-3 py-2 text-sm leading-relaxed text-zinc-700 dark:bg-accent-700/10 dark:text-zinc-300">
            On this map I have {ancestors(ME).size} academic ancestors across {mentorsOf(ME).length} labs, going back {generationsUp(ME)} generations. Follow
            the orange lines to see where those branches published with the rest of the field.
          </p>
        )}
        <Relations person={person} onSelect={onSelect} />
      </div>
    </div>
  );
}

function stepLine(s: PathStep, onSelect: (id: string) => void): ReactNode {
  const from = <PersonLink id={s.from} onSelect={onSelect} />;
  const to = <PersonLink id={s.to} onSelect={onSelect} />;
  if (s.paper) {
    return (
      <>
        {from} <span className="text-zinc-600 dark:text-zinc-400">wrote a paper with</span> {to}
        <div className="text-xs text-zinc-600 dark:text-zinc-400">
          “{s.paper.title}” ({s.paper.venue}, {s.paper.year})
        </div>
      </>
    );
  }
  const l = s.link!;
  return (
    <>
      {from} <span className="text-zinc-600 dark:text-zinc-400">{s.kind === "mentor" ? "trained with" : "mentored"}</span> {to}
      <div className="text-xs text-zinc-600 dark:text-zinc-400">
        {TREE_LINK_LABEL[l.kind]}, {l.when}
      </div>
    </>
  );
}

function ConnectionFinder({
  pair,
  path,
  active,
  onPair,
  onSurprise,
  onSelect,
}: {
  pair: [string, string];
  path: PathStep[] | null;
  active: boolean;
  onPair: (p: [string, string]) => void;
  onSurprise: () => void;
  onSelect: (id: string) => void;
}) {
  const choose = (i: 0 | 1, id: string) => onPair(i === 0 ? [id, pair[1]] : [pair[0], id]);
  return (
    <div className="rounded-md border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold tracking-tight">How are they connected?</h3>
        <button type="button" className="btn btn-outline px-2.5 py-1 text-xs" onClick={onSurprise}>
          Surprise me
        </button>
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm">
        {([0, 1] as const).map((i) => (
          <select
            key={i}
            aria-label={i === 0 ? "First person" : "Second person"}
            value={pair[i]}
            onChange={(e) => choose(i, e.target.value)}
            className={`min-w-0 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900 ${i === 1 ? "order-3" : ""}`}
          >
            {byName.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === ME ? "Me (Qin Liu)" : p.name}
              </option>
            ))}
          </select>
        ))}
        <span className="order-2 text-zinc-500" aria-hidden="true">
          ↔
        </span>
      </div>
      <div className="mt-3" aria-live="polite">
        {!active ? (
          <button type="button" className="text-sm font-medium text-accent-600 hover:underline dark:text-accent-300" onClick={() => onPair(pair)}>
            Show the connection on the map →
          </button>
        ) : path === null ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            This slice of the map does not connect them. In the full family almost everyone is linked; this map shows only a few dozen people.
          </p>
        ) : path.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Pick two different people.</p>
        ) : (
          <div key={pair.join()} className="animate-fade-up">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              <span className="num font-mono font-semibold text-accent-600 dark:text-accent-300">{path.length}</span> {path.length === 1 ? "step" : "steps"} apart
            </p>
            <ol className="mt-2 space-y-1.5 border-l-2 border-accent-500/30 pl-3 text-sm">
              {path.map((s, i) => (
                <li key={i}>{stepLine(s, onSelect)}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}

function ListView({ onSelect, selected }: { onSelect: (id: string) => void; selected: string }) {
  const people = TREE_LAYOUT.rows.flatMap((r) => (r.kind === "person" ? [personById.get(r.id)!] : []));
  return (
    <ol className="divide-y divide-zinc-200 dark:divide-zinc-800">
      {people.map((p) => (
        <li key={p.id} className={`px-3 py-3 ${p.id === selected ? "bg-accent-50/60 dark:bg-accent-500/10" : ""}`}>
          <div className="mb-1.5">
            <button type="button" onClick={() => onSelect(p.id)} className="font-semibold hover:underline">
              {p.id === ME ? "Qin Liu (me)" : p.name}
            </button>
            {p.honour && <span className="ml-1.5 text-xs text-amber-700 dark:text-amber-300">{p.honour}</span>}
            <span className="text-sm text-zinc-600 dark:text-zinc-400"> · {p.where}</span>
          </div>
          <Relations person={p} onSelect={onSelect} />
        </li>
      ))}
    </ol>
  );
}

export function FamilyTree() {
  const [selected, setSelected] = useState(ME);
  const [showPapers, setShowPapers] = useState(true);
  const [view, setView] = useState<"map" | "circle" | "list">("map");
  const [period, setPeriod] = useState<Period>("all");
  const [pair, setPair] = useState<[string, string]>([ME, "hubel"]);
  const [mode, setMode] = useState<"lineage" | "path">("lineage");
  const [hover, setHover] = useState<Hover | null>(null);
  const [scrollRef, width] = usePlotWidth();
  const { rows, height } = TREE_LAYOUT;

  const path = useMemo(() => (mode === "path" ? connection(pair[0], pair[1]) : null), [mode, pair]);

  const focus = useMemo(() => {
    if (mode === "path" && path) {
      const people = new Set(path.flatMap((s) => [s.from, s.to]));
      return {
        people,
        lineage: people,
        links: new Set(path.flatMap((s) => (s.link ? [s.link] : []))),
        papers: new Set(path.flatMap((s) => (s.paper ? [s.paper] : []))),
      };
    }
    const up = ancestors(selected);
    const lineage = new Set([selected, ...up, ...descendants(selected)]);
    // Papers drawn in full: the selected person's own and their teachers' (for me, where my
    // branch meets the rest of the field). Other papers stay as small ◆ marks.
    const papers = new Set(TREE_PAPERS.filter((p) => p.authors.some((a) => a === selected || up.has(a))));
    return {
      people: new Set([...lineage, ...[...papers].flatMap((p) => p.authors)]),
      lineage,
      links: lineageLinks(selected),
      papers,
    };
  }, [mode, path, selected]);

  // On narrow screens the plot scrolls; start at the recent end, where most of the links are.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = el.scrollWidth;
  }, [scrollRef, view]);

  function select(id: string) {
    setSelected(id);
    setMode("lineage");
  }

  function surprise() {
    const ids = TREE_PEOPLE.map((p) => p.id);
    let a = ids[Math.floor(Math.random() * ids.length)]!;
    let b = ids[Math.floor(Math.random() * ids.length)]!;
    for (let i = 0; i < 20 && (a === b || !connection(a, b) || connection(a, b)!.length < 3); i++) {
      a = ids[Math.floor(Math.random() * ids.length)]!;
      b = ids[Math.floor(Math.random() * ids.length)]!;
    }
    setPair([a, b]);
    setMode("path");
  }

  const y = (id: string) => rowY.get(id)!;
  const x = (e: TreeLink | TreePaper) => xOf(e.year, width) + (eventNudge.get(e) ?? 0);

  const linkMark = (l: TreeLink, on: boolean) => {
    const lx = x(l);
    const y0 = y(l.from);
    const y1 = y(l.to);
    const dir = y1 > y0 ? 1 : -1;
    const tone = on ? "stroke-accent-600 fill-accent-600 dark:stroke-accent-400 dark:fill-accent-400" : "stroke-zinc-400 fill-zinc-400 dark:stroke-zinc-600 dark:fill-zinc-600";
    return (
      <g key={`${l.from}-${l.to}`} className={tone}>
        <line x1={lx} y1={y0} x2={lx} y2={y1 - dir * 6} strokeWidth={on ? 2 : 1.25} strokeDasharray={DASH[l.kind]} />
        <circle cx={lx} cy={y0} r={on ? 3 : 2.25} />
        <path d={`M${lx} ${y1 - dir * 1} L${lx - 3.75} ${y1 - dir * 7.5} L${lx + 3.75} ${y1 - dir * 7.5} Z`} strokeWidth={0} />
        <line
          x1={lx}
          y1={y0}
          x2={lx}
          y2={y1}
          stroke="transparent"
          strokeWidth={10}
          className="cursor-pointer"
          onPointerEnter={() => setHover({ kind: "link", link: l })}
          onPointerLeave={() => setHover(null)}
          onClick={() => select(l.to)}
        />
      </g>
    );
  };

  const paperMark = (p: TreePaper, on: boolean) => {
    const px = x(p);
    const ys = p.authors.map(y).sort((a, b) => a - b);
    const hovered = hover?.kind === "paper" && hover.paper === p;
    const full = on || hovered;
    const enter = () => setHover({ kind: "paper", paper: p });
    return (
      <g key={p.id} className={full ? "" : "opacity-60"}>
        {full && <line x1={px} y1={ys[0]} x2={px} y2={ys.at(-1)} strokeWidth={on ? 2 : 1.5} className="stroke-orange-600" />}
        {ys.map((py) => (
          <path
            key={py}
            d={`M${px} ${py - (full ? 5 : 4)} L${px + (full ? 5 : 4)} ${py} L${px} ${py + (full ? 5 : 4)} L${px - (full ? 5 : 4)} ${py} Z`}
            strokeWidth={1.5}
            className="fill-orange-600 stroke-white dark:stroke-zinc-900"
          />
        ))}
        {full ? (
          <line
            x1={px}
            y1={ys[0]! - 6}
            x2={px}
            y2={ys.at(-1)! + 6}
            stroke="transparent"
            strokeWidth={12}
            className="cursor-pointer"
            onPointerEnter={enter}
            onPointerLeave={() => setHover(null)}
            onClick={enter}
          />
        ) : (
          ys.map((py) => (
            <circle key={py} cx={px} cy={py} r={9} fill="transparent" className="cursor-pointer" onPointerEnter={enter} onPointerLeave={() => setHover(null)} onClick={enter} />
          ))
        )}
      </g>
    );
  };

  const hoveredRow = hover?.kind === "person" ? hover.id : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
        <button type="button" className="btn btn-primary px-3 py-1.5 text-xs" onClick={() => select(ME)}>
          Trace my roots
        </button>
        {view === "circle" ? (
          <>
          <select
            aria-label="Person in the middle"
            value={selected}
            onChange={(e) => select(e.target.value)}
            className="min-w-0 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            {byName.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === ME ? "Me (Qin Liu)" : p.name}
              </option>
            ))}
          </select>
          <div className="flex rounded-md border border-zinc-300 p-0.5 text-xs dark:border-zinc-700" role="group" aria-label="Years">
            {(["all", "recent"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
                className={`rounded px-2.5 py-1 font-medium ${period === p ? "bg-accent-600 text-white" : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
              >
                {p === "all" ? "All years" : "Last 10 years"}
              </button>
            ))}
          </div>
          </>
        ) : (
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input type="checkbox" checked={showPapers} onChange={(e) => setShowPapers(e.target.checked)} />
            Papers written together
          </label>
        )}
        <div className="ml-auto flex rounded-md border border-zinc-300 p-0.5 text-xs dark:border-zinc-700" role="group" aria-label="View">
          {(["map", "circle", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded px-2.5 py-1 font-medium ${view === v ? "bg-accent-600 text-white" : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
            >
              {v === "map" ? "Map" : v === "circle" ? "Circle" : "List"}
            </button>
          ))}
        </div>
      </div>

      {view === "map" ? (
        <>
          <Readout hover={hover} selected={selected} chain={mode === "path" && path ? pair : null} />
          <div className="relative flex" onPointerLeave={() => setHover(null)}>
            {/* Names stay put while the plot scrolls sideways on narrow screens. */}
            <div className="relative shrink-0 border-r border-zinc-200 dark:border-zinc-800" style={{ width: NAME_W, height }}>
              <div className="absolute inset-x-0 top-0 flex items-end px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500" style={{ height: AXIS_H }}>
                Person
              </div>
              {rows.map((r) => {
                if (r.kind === "heading") return null;
                const p = personById.get(r.id)!;
                const isSel = mode === "lineage" && r.id === selected;
                const strong = focus.people.has(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => select(r.id)}
                    onFocus={() => setHover({ kind: "person", id: r.id })}
                    onBlur={() => setHover(null)}
                    onPointerEnter={() => setHover({ kind: "person", id: r.id })}
                    aria-pressed={isSel}
                    aria-label={`${p.name}${p.honour ? `, ${p.honour}` : ""}. ${p.where}.`}
                    style={{ top: r.y, height: r.h }}
                    className={`absolute inset-x-0 flex items-center gap-1 truncate px-2 text-left text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 ${
                      isSel
                        ? "bg-accent-50 font-semibold text-accent-800 dark:bg-accent-500/15 dark:text-accent-100"
                        : hoveredRow === r.id
                          ? "bg-zinc-100 dark:bg-zinc-800"
                          : r.zebra
                            ? "bg-zinc-50 dark:bg-zinc-900/60"
                            : ""
                    } ${!isSel && strong ? "font-semibold text-zinc-900 dark:text-zinc-100" : ""} ${!isSel && !strong ? "text-zinc-500" : ""}`}
                  >
                    <span className="truncate">{r.id === ME ? "Qin Liu (me)" : p.name}</span>
                    {p.honour && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400" aria-hidden="true">
                        ★
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto">
              <svg
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
                role="img"
                aria-label="Timeline of mentoring links and papers written together. The selected person's teachers, trainees and papers are listed below the map."
                className="block"
              >
                {rows.map((r) =>
                  r.kind === "person" ? (
                    <rect
                      key={r.id}
                      x={0}
                      y={r.y}
                      width={width}
                      height={r.h}
                      className={
                        mode === "lineage" && r.id === selected
                          ? "fill-accent-50 dark:fill-accent-500/15"
                          : hoveredRow === r.id
                            ? "fill-zinc-100 dark:fill-zinc-800"
                            : r.zebra
                              ? "fill-zinc-50 dark:fill-zinc-900/60"
                              : "fill-transparent"
                      }
                    />
                  ) : null,
                )}
                <g aria-hidden="true">
                  {DECADES.map((d) => {
                    const dx = xOf(d, width);
                    return (
                      <g key={d}>
                        <line x1={dx} y1={AXIS_H} x2={dx} y2={height - FOOT_H} strokeWidth={1} className="stroke-zinc-200 dark:stroke-zinc-800" />
                        <text x={dx} y={AXIS_H - 9} textAnchor="middle" className="fill-zinc-500 text-[10.5px]">
                          {d}
                        </text>
                        <text x={dx} y={height - FOOT_H + 16} textAnchor="middle" className="fill-zinc-500 text-[10.5px]">
                          {d}
                        </text>
                      </g>
                    );
                  })}
                </g>
                {TREE_LINKS.filter((l) => !focus.links.has(l)).map((l) => linkMark(l, false))}
                {showPapers && TREE_PAPERS.filter((p) => !focus.papers.has(p)).map((p) => paperMark(p, false))}
                {TREE_LINKS.filter((l) => focus.links.has(l)).map((l) => linkMark(l, true))}
                {showPapers && TREE_PAPERS.filter((p) => focus.papers.has(p)).map((p) => paperMark(p, true))}
              </svg>
            </div>

            {/* Section headings span both columns. */}
            {rows.map((r) =>
              r.kind === "heading" ? (
                <div
                  key={r.label}
                  className="pointer-events-none absolute inset-x-0 flex items-end border-t border-zinc-200 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-accent-700 dark:border-zinc-800 dark:text-accent-300"
                  style={{ top: r.y, height: r.h }}
                >
                  {r.label}
                </div>
              ) : null,
            )}
          </div>
          <Legend />
        </>
      ) : view === "circle" ? (
        <CircleView selected={selected} onSelect={select} period={period} />
      ) : (
        <ListView onSelect={select} selected={selected} />
      )}

      <div className="grid gap-4 border-t border-zinc-200 p-3 dark:border-zinc-800 md:grid-cols-2">
        <PersonCard person={personById.get(selected)!} onSelect={select} />
        <ConnectionFinder pair={pair} path={path} active={mode === "path"} onPair={(p) => {
            setPair(p);
            setMode("path");
          }} onSurprise={surprise} onSelect={select} />
      </div>
    </div>
  );
}
