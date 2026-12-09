"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import data from "@/content/circles.json";
import { TREE_LINK_LABEL } from "@/content/learn";
import {
  CIRCLE_H,
  CIRCLE_MIN_W,
  FIELD_GROUPS,
  RING_R,
  labelOf,
  layoutCircle,
  pairsAmong,
  radiusFor,
  widthFor,
  type CircleNode,
  type CirclesData,
  type FieldGroup,
  type Period,
} from "@/lib/circle";

// Loaded only when someone opens the Circle view (see FamilyTree), with its data file.
const DATA = data as unknown as CirclesData;
const DASH = { phd: undefined, postdoc: "5 3", research: "1.5 3" } as const;
// Checked with the dataviz palette validator, all pairs (any node can sit next to any other), on
// the card surfaces: light #2f5d9e, #ea580c, #0d9488 on white; dark #5a8dcd, #ea580c, #00a888 on
// zinc-900. Colour-blind separation and the normal-vision floor pass in both. Gray is "other".
const STYLE: Record<FieldGroup, { fill: string; swatch: string }> = {
  neuro: { fill: "fill-accent-600 dark:fill-accent-400", swatch: "bg-accent-600 dark:bg-accent-400" },
  med: { fill: "fill-orange-600", swatch: "bg-orange-600" },
  tech: { fill: "fill-teal-600 dark:fill-[#00a888]", swatch: "bg-teal-600 dark:bg-[#00a888]" },
  other: { fill: "fill-zinc-400 dark:fill-zinc-500", swatch: "bg-zinc-400 dark:bg-zinc-500" },
};
const GROUP_LABEL = Object.fromEntries(FIELD_GROUPS.map((g) => [g.id, g.label]));
const num = new Intl.NumberFormat("en-US");
const SNAPSHOT = new Date(`${DATA.snapshot}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const HALO = "[paint-order:stroke] stroke-white dark:stroke-zinc-900";

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(CIRCLE_MIN_W);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const papersLine = (n: CircleNode, centre: string) =>
  n.tie ? `${n.tie.papers} ${n.tie.papers === 1 ? "paper" : "papers"} with ${centre}, ${n.tie.first === n.tie.last ? n.tie.first : `${n.tie.first}–${n.tie.last}`}` : null;

/** Arrowhead at (x, y), pointing along (dx, dy). */
function arrow(x: number, y: number, dx: number, dy: number): string {
  const len = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / len, dy / len];
  const [bx, by] = [x - ux * 8, y - uy * 8];
  return `M${x} ${y} L${bx - uy * 4} ${by + ux * 4} L${bx + uy * 4} ${by - ux * 4} Z`;
}

export default function CircleView({ selected, onSelect, period }: { selected: string; onSelect: (id: string) => void; period: Period }) {
  const [boxRef, width] = useWidth();
  const layout = useMemo(() => layoutCircle(selected, DATA, period, width), [selected, period, width]);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const { cx, cy, centre, nodes, maxPapers, record } = layout;

  useEffect(() => {
    setHover(null);
    setPinned(null);
  }, [selected, period]);

  // On narrow screens the drawing scrolls sideways; start with the centre in view.
  useEffect(() => {
    const el = boxRef.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [boxRef, selected]);

  const activeKey = hover ?? pinned;
  const active = activeKey === centre.key ? centre : nodes.find((n) => n.key === activeKey) ?? null;
  const from = period === "recent" ? DATA.recentFrom : -Infinity;

  // Who else in the circle the pointed-at person wrote papers with, on the centre's papers.
  const chords = useMemo(() => {
    if (!active?.memberId || !record) return [];
    const byMember = new Map(nodes.flatMap((n) => (n.memberId ? [[n.memberId, n] as const] : [])));
    const out: { other: CircleNode; count: number }[] = [];
    for (const [key, count] of pairsAmong(record, new Set(byMember.keys()), from)) {
      const [a, b] = key.split("|") as [string, string];
      if (a !== active.memberId && b !== active.memberId) continue;
      const other = byMember.get(a === active.memberId ? b : a);
      if (other) out.push({ other, count });
    }
    return out;
  }, [active, nodes, record, from]);
  const linked = new Set(chords.map((c) => c.other.key));

  function activate(n: CircleNode) {
    if (n.treeId && n.role !== "centre") onSelect(n.treeId);
    else setPinned((k) => (k === n.key ? null : n.key));
  }

  let readout: ReactNode;
  if (!active && record && !nodes.some((n) => n.role === "coauthor")) {
    readout = (
      <>
        <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{centre.name}</strong>: no papers with co-authors in OpenAlex since {DATA.recentFrom}, so the ring is empty.
        Switch to All years to see their {num.format(record.counted)} papers ({record.first}–{record.last}).
      </>
    );
  } else if (!active) {
    readout = record ? (
      <>
        <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{centre.name}</strong>: the {nodes.filter((n) => n.role === "coauthor").length}{" "}
        people they wrote the most papers with{period === "recent" ? ` since ${DATA.recentFrom}` : ""}, from {num.format(record.counted)} papers in OpenAlex (
        {record.first}–{record.last}). Teachers above, trainees below. Point at anyone for details; click someone with a ring to move the circle to them.
      </>
    ) : (
      <>
        <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{centre.name}</strong>:{" "}
        {selected === "qin"
          ? "no publication record is loaded for me, so my circle shows the labs I have trained in."
          : "no reliable publication record in OpenAlex for this person, so the circle shows only their teachers and trainees on the tree."}
      </>
    );
  } else {
    const bits: string[] = [active.place, active.openalexId ? GROUP_LABEL[active.group]! : ""];
    if (active.link) bits.push(active.role === "mentor" ? `trained ${centre.name}: ${TREE_LINK_LABEL[active.link.kind]}, ${active.link.when}` : `trained with ${centre.name}: ${TREE_LINK_LABEL[active.link.kind]}, ${active.link.when}`);
    const pl = papersLine(active, centre.name);
    if (pl) bits.push(pl);
    if (active.cites !== null) bits.push(`cited ${num.format(active.cites)} times`);
    if (chords.length) bits.push(`wrote with ${chords.length} others in this circle`);
    readout = (
      <>
        <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{active.name}</strong> · {bits.filter(Boolean).join(" · ")}
      </>
    );
  }

  const ringNodes = nodes.filter((n) => n.role === "coauthor");
  const familyNodes = nodes.filter((n) => n.role !== "coauthor");
  const dim = (n: CircleNode) => !n.recent && period === "all";

  return (
    <div>
      <div className="min-h-[2.75rem] border-b border-zinc-200 px-3 py-2 text-[13px] leading-snug text-zinc-700 dark:border-zinc-800 dark:text-zinc-300" aria-live="polite">
        {readout}
      </div>

      <p className="px-3 pt-2 text-xs text-zinc-500 sm:hidden">Swipe sideways to see the whole circle; everyone in it is also in the table below.</p>
      <div ref={boxRef} className="overflow-x-auto" onPointerLeave={() => setHover(null)}>
        <svg
          width={layout.width}
          height={CIRCLE_H}
          viewBox={`0 0 ${layout.width} ${CIRCLE_H}`}
          role="img"
          aria-label={
            selected === "qin"
              ? "My circle: the labs I have trained in, shown above me. They are also listed in the table below."
              : `${centre.name}'s circle: teachers above, trainees below and the people they wrote the most papers with around them. The same people are listed in the table below.`
          }
          className="mx-auto block"
        >
          <circle cx={cx} cy={cy} r={RING_R} fill="none" strokeDasharray="2 5" className="stroke-zinc-200 dark:stroke-zinc-800" />

          {ringNodes.map((n) => {
            const on = n.key === activeKey || n.key === hover;
            return (
              <line
                key={`e-${n.key}`}
                x1={cx}
                y1={cy}
                x2={n.x}
                y2={n.y}
                strokeWidth={widthFor(n.tie?.papers ?? 0, maxPapers)}
                strokeLinecap="round"
                className={on ? "stroke-accent-600 dark:stroke-accent-400" : "stroke-zinc-300 dark:stroke-zinc-700"}
                opacity={dim(n) && !on ? 0.5 : 1}
              />
            );
          })}

          {familyNodes.map((n) => {
            const down = n.role === "mentor";
            const [x1, y1, x2, y2] = down ? [n.x, n.y, cx, cy] : [cx, cy, n.x, n.y];
            const tr = down ? centre.r + 3 : n.r + 3;
            const len = Math.hypot(x2 - x1, y2 - y1) || 1;
            const [ex, ey] = [x2 - ((x2 - x1) / len) * tr, y2 - ((y2 - y1) / len) * tr];
            return (
              <g key={`f-${n.key}`} className="fill-accent-600 stroke-accent-600 dark:fill-accent-400 dark:stroke-accent-400">
                <line x1={x1} y1={y1} x2={ex - ((x2 - x1) / len) * 6} y2={ey - ((y2 - y1) / len) * 6} strokeWidth={widthFor(n.tie?.papers ?? 0, maxPapers)} strokeDasharray={DASH[n.link!.kind]} />
                <path d={arrow(ex, ey, x2 - x1, y2 - y1)} strokeWidth={0} />
              </g>
            );
          })}

          {active &&
            chords.map(({ other, count }) => {
              const mx = (active.x + other.x) / 2;
              const my = (active.y + other.y) / 2;
              return (
                <path
                  key={`c-${other.key}`}
                  d={`M${active.x} ${active.y} Q${cx + (mx - cx) * 0.6} ${cy + (my - cy) * 0.6} ${other.x} ${other.y}`}
                  fill="none"
                  strokeWidth={1 + Math.min(count, 8) * 0.4}
                  className="stroke-accent-500/70"
                />
              );
            })}

          {[...nodes, centre].map((n) => {
            const lab = labelOf(n);
            const on = n.key === activeKey;
            const faded = dim(n) && !on && !linked.has(n.key);
            const strong = n.role === "centre" || on || linked.has(n.key);
            return (
              <g
                key={`n-${n.key}`}
                className="cursor-pointer"
                onPointerEnter={() => setHover(n.key)}
                onPointerLeave={() => setHover(null)}
                onClick={() => activate(n)}
              >
                {n.treeId && n.role !== "centre" && <circle cx={n.x} cy={n.y} r={n.r + 3} fill="none" strokeWidth={1.5} className="stroke-zinc-900 dark:stroke-zinc-100" opacity={faded ? 0.45 : 1} />}
                <circle cx={n.x} cy={n.y} r={n.r} strokeWidth={2} className={`${STYLE[n.group].fill} stroke-white dark:stroke-zinc-900`} opacity={faded ? 0.45 : 1} />
                {on && <circle cx={n.x} cy={n.y} r={n.r + 6} fill="none" strokeWidth={2} className="stroke-accent-500" />}
                <text
                  x={lab.x}
                  y={n.side === "left" || n.side === "right" ? lab.y - 2 : lab.y}
                  textAnchor={lab.anchor}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  className={`${HALO} ${n.role === "centre" ? "text-[14px] font-semibold" : "text-[12px] font-medium"} ${
                    faded ? "fill-zinc-500 dark:fill-zinc-400" : strong ? "fill-zinc-950 dark:fill-white" : "fill-zinc-800 dark:fill-zinc-200"
                  }`}
                >
                  {lab.name}
                </text>
                <text
                  x={lab.x}
                  y={n.side === "left" || n.side === "right" ? lab.y + 11 : lab.y + 13}
                  textAnchor={lab.anchor}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  className={`${HALO} fill-zinc-500 text-[10.5px] dark:fill-zinc-400`}
                >
                  {lab.place}
                </text>
                <circle cx={n.x} cy={n.y} r={Math.max(n.r + 6, 12)} fill="transparent" />
              </g>
            );
          })}
        </svg>
      </div>

      <CircleLegend maxPapers={maxPapers} hidden={layout.hidden} ties={nodes.some((n) => n.tie)} />

      <CircleTable layout={layout} period={period} onHover={setHover} onActivate={activate} activeKey={activeKey} />
    </div>
  );
}

function CircleLegend({ maxPapers, hidden, ties }: { maxPapers: number; hidden: number; ties: boolean }) {
  const size = (cites: number) => {
    const r = radiusFor(cites);
    return (
      <svg width={2 * r + 4} height={30} aria-hidden="true">
        <circle cx={r + 2} cy={15} r={r} className="fill-zinc-400 dark:fill-zinc-500" />
      </svg>
    );
  };
  const width = (papers: number) => (
    <svg width="30" height="12" aria-hidden="true">
      <line x1="2" y1="6" x2="28" y2="6" strokeWidth={widthFor(papers, maxPapers)} strokeLinecap="round" className="stroke-zinc-400 dark:stroke-zinc-500" />
    </svg>
  );
  const dash = (d?: string) => (
    <svg width="26" height="10" aria-hidden="true">
      <line x1="1" y1="5" x2="19" y2="5" strokeWidth="1.6" strokeDasharray={d} className="stroke-accent-600 dark:stroke-accent-400" />
      <path d="M19 1.5 L25 5 L19 8.5 Z" className="fill-accent-600 dark:fill-accent-400" />
    </svg>
  );
  return (
    <div className="space-y-1.5 border-t border-zinc-200 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {FIELD_GROUPS.map((g) => (
          <span key={g.id} className="flex items-center gap-1.5">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${STYLE[g.id].swatch}`} aria-hidden="true" /> {g.label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <svg width="16" height="16" aria-hidden="true">
            <circle cx="8" cy="8" r="4" className="fill-zinc-400 dark:fill-zinc-500" />
            <circle cx="8" cy="8" r="7" fill="none" strokeWidth="1.5" className="stroke-zinc-900 dark:stroke-zinc-100" />
          </svg>
          On the family tree: click to move the circle
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="flex items-center gap-1">
          Cited {size(1000)} 1,000 {size(10_000)} 10,000 {size(100_000)} 100,000+ times
        </span>
        {ties && (
          <span className="flex items-center gap-1.5">
            {maxPapers > 1 ? (
              <>
                {width(1)} 1 paper {width(maxPapers)} {maxPapers} papers together
              </>
            ) : (
              <>{width(1)} 1 paper together</>
            )}
          </span>
        )}
        <span className="flex items-center gap-1.5">{dash()} PhD</span>
        <span className="flex items-center gap-1.5">{dash(DASH.postdoc)} Postdoc</span>
        <span className="flex items-center gap-1.5">{dash(DASH.research)} Research training</span>
        {ties && <span>Faded: no paper together since {DATA.recentFrom}</span>}
      </div>
      <p>
        Field is each person&apos;s most frequent research area in OpenAlex; places are their latest listed affiliation, so they can lag a move.
        {hidden > 0 && ` ${hidden} more co-authors with fewer papers are not drawn.`} Snapshot from {SNAPSHOT}.
      </p>
    </div>
  );
}

function CircleTable({
  layout,
  period,
  onHover,
  onActivate,
  activeKey,
}: {
  layout: ReturnType<typeof layoutCircle>;
  period: Period;
  onHover: (key: string | null) => void;
  onActivate: (n: CircleNode) => void;
  activeKey: string | null;
}) {
  const rows = [...layout.nodes].sort((a, b) => {
    const rank = (n: CircleNode) => (n.role === "mentor" ? 0 : n.role === "trainee" ? 1 : 2);
    return rank(a) - rank(b) || (b.tie?.papers ?? 0) - (a.tie?.papers ?? 0);
  });
  if (!rows.length) return null;
  const head = "px-2 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-zinc-500";
  return (
    <div className="overflow-x-auto border-t border-zinc-200 dark:border-zinc-800">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="px-3 pt-3 text-left text-sm font-semibold">
          Everyone in {layout.centre.treeId === "qin" ? "my" : `${layout.centre.name}'s`} circle{period === "recent" ? ` since ${DATA.recentFrom}` : ""}
        </caption>
        <thead>
          <tr className="border-b border-zinc-200 dark:border-zinc-800">
            <th scope="col" className={`${head} pl-3`}>
              Person
            </th>
            <th scope="col" className={head}>
              Where
            </th>
            <th scope="col" className={head}>
              Field
            </th>
            <th scope="col" className={`${head} text-right`}>
              Papers together
            </th>
            <th scope="col" className={head}>
              Years
            </th>
            <th scope="col" className={`${head} pr-3 text-right`}>
              Cited
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => (
            <tr key={n.key} className={`border-b border-zinc-100 last:border-0 dark:border-zinc-800/70 ${n.key === activeKey ? "bg-accent-50/70 dark:bg-accent-500/10" : ""}`}>
              <td className="py-1.5 pl-3 pr-2">
                <button
                  type="button"
                  onClick={() => onActivate(n)}
                  onFocus={() => onHover(n.key)}
                  onBlur={() => onHover(null)}
                  onPointerEnter={() => onHover(n.key)}
                  onPointerLeave={() => onHover(null)}
                  className={`text-left hover:underline ${n.treeId ? "font-semibold text-accent-700 dark:text-accent-300" : "font-medium"}`}
                >
                  {n.name}
                </button>
                {n.link && (
                  <span className="ml-1.5 text-xs text-zinc-500">
                    {n.role === "mentor" ? "teacher" : "trainee"} · {TREE_LINK_LABEL[n.link.kind]}
                  </span>
                )}
              </td>
              <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">{n.place}</td>
              <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">
                {n.openalexId ? (
                  <span className="flex items-center gap-1.5">
                    <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${STYLE[n.group].swatch}`} aria-hidden="true" />
                    {GROUP_LABEL[n.group]}
                  </span>
                ) : (
                  "–"
                )}
              </td>
              <td className="num px-2 py-1.5 text-right font-mono">{n.tie?.papers ?? "–"}</td>
              <td className="num px-2 py-1.5 font-mono text-zinc-600 dark:text-zinc-400">{n.tie ? (n.tie.first === n.tie.last ? n.tie.first : `${n.tie.first}–${n.tie.last}`) : "–"}</td>
              <td className="num py-1.5 pl-2 pr-3 text-right font-mono text-zinc-600 dark:text-zinc-400">{n.cites !== null ? num.format(n.cites) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
