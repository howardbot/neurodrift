#!/usr/bin/env python3
"""Who each person on the family tree writes papers with: a snapshot from OpenAlex.

    python3 scripts/make-circles.py                    # writes content/circles.json
    python3 scripts/make-circles.py --cache /tmp/oa    # reuse earlier responses

For every person in AUTHORS, fetch their papers from OpenAlex (https://openalex.org, CC0),
count how many they wrote with each co-author, and keep the strongest ties, over the whole
career and over the last ten years. The Circle view on /learn/family-tree draws them.

So that a count means "worked together" rather than "both signed something":
- only journal articles, reviews and letters count: no preprints, so a paper and its preprint
  are not counted twice, and no book chapters, which OpenAlex lists one by one (a single
  textbook would otherwise count as dozens of papers); each title counts once;
- papers with more than MAX_AUTHORS authors (large consortia) are left out;
- a co-author needs at least MIN_PAPERS papers with the person, unless they are on the tree.

OpenAlex sometimes splits one person into several profiles. A co-author's profiles that share
a full name are merged, and profiles that look like the person themselves are dropped.

Needs only the standard library, and fits in OpenAlex's free daily allowance without an API
key (about 140 list requests; name lookups and single records are free). It sends a generic
User-Agent and nothing personal.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter

API = "https://api.openalex.org"
HEADERS = {"User-Agent": "coauthor-circles/1.0"}
TYPES = "article|review|letter"
MAX_AUTHORS = 25
MIN_PAPERS = 2
TOP = 30  # strongest ties kept per person, for each of the two periods
OUT = os.path.join(os.path.dirname(__file__), "..", "content", "circles.json")

# Family-tree id -> OpenAlex author IDs. Each was checked by hand: taken from the authors of
# the tree's own papers where possible, otherwise matched on name, institution and field.
# Left out on purpose: people who worked mostly before OpenAlex's records are reliable, and
# Hui Ma, whose OpenAlex profile mixes several researchers of that name.
AUTHORS = {
    "mountcastle": ["A5112160956"],
    "merzenich": ["A5030940799"],
    "hubel": ["A5109168228"],
    "wiesel": ["A5108520299", "A5111600802"],
    "hopfield": ["A5001584643"],
    "rumelhart": ["A5048240638"],
    "ebner": ["A5110028287"],
    "burrows": ["A5091210995"],
    "sejnowski": ["A5044141636"],
    "hinton": ["A5108093963"],
    "georgopoulos": ["A5071212354", "A5113715993"],
    "lisberger": ["A5023287471"],
    "adelson": ["A5021989698"],
    "donoghue": ["A5029666654"],
    "spira": ["A5086138782"],
    "shappir": ["A5111665132"],
    "chapin": ["A5109966122"],
    "jordan": ["A5049812527"],
    "schwartz": ["A5069968340"],
    "andersen": ["A5059911759"],
    "henn": ["A5109545275", "A5045160985"],
    "hess": ["A5009135873"],
    "angelaki": ["A5040043542", "A5111962590"],
    "laurent": ["A5069810478"],
    "bradley": ["A5103559811"],
    "nicolelis": ["A5048735359"],
    "dayan": ["A5075063030"],
    "wolpert": ["A5024986150"],
    "sahani": ["A5035341421"],
    "shenoy": ["A5002781267"],
    "simoncelli": ["A5080476548"],
    "hatsopoulos": ["A5085676248"],
    "jasanoff": ["A5032719834"],
    "hochberg": ["A5032110460"],
    "henderson": ["A5009856256"],
    "taylor": ["A5029572250"],
    "bensmaia": ["A5025038084"],
    "chang": ["A5091099837"],
    "carmena": ["A5024864142"],
    "kording": ["A5072047827"],
    "churchland": ["A5082110761"],
    "yu": ["A5021795142"],
    "paninski": ["A5023278055"],
    "pillow": ["A5047908820"],
    "rosenberg": ["A5047863640"],
    "hai": ["A5056469818"],
    "willett": ["A5069025834"],
    "ganguly": ["A5078387994"],
    "orsborn": ["A5017263213"],
}
# Tree people who turn up as someone's co-author but get no circle of their own.
ALSO = {"A5068510106": "bard"}
TREE_OF = {aid: tid for tid, ids in AUTHORS.items() for aid in ids} | ALSO


def fetch(url: str, cache: str | None) -> dict:
    path = os.path.join(cache, hashlib.sha1(url.encode()).hexdigest()[:20] + ".json") if cache else None
    if path and os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
                data = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(2**attempt)
                continue
            raise
    else:
        raise RuntimeError(f"OpenAlex kept failing for {url}")
    time.sleep(0.12)
    if path:
        with open(path, "w") as f:
            json.dump(data, f)
    return data


def short(openalex_url: str) -> str:
    return openalex_url.rsplit("/", 1)[-1]


def name_key(name: str) -> str:
    """'Terrence J. Sejnowski' -> 'terrence sejnowski': first and last full names, no initials."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    parts = [p for p in re.split(r"[^a-z]+", s) if p]
    full = [p for p in parts if len(p) > 1]
    return f"{full[0]} {full[-1]}" if len(full) >= 2 else " ".join(parts)


def initial_key(name: str) -> str:
    """'Nicholas G. Hatsopoulos' -> 'n hatsopoulos'."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    parts = [p for p in re.split(r"[^a-z]+", s) if p]
    return f"{parts[0][0]} {parts[-1]}" if len(parts) >= 2 else " ".join(parts)


def works_of(ids: list[str], cache: str | None) -> list[dict]:
    # Numbered pages, not cursors: cursor paging needs an API key, numbered pages do not
    # (they stop at 10,000 results, far more than anyone here has).
    flt = f"author.id:{'|'.join(ids)},type:{TYPES}"
    works, page_no = [], 1
    while True:
        url = f"{API}/works?filter={flt}&per-page=200&select=id,title,publication_year,authorships&page={page_no}"
        page = fetch(url, cache)
        works += page["results"]
        if len(page["results"]) < 200 or len(works) >= page["meta"]["count"]:
            return works
        page_no += 1


def details(ids: list[str], cache: str | None) -> dict[str, dict]:
    sel = "id,display_name,last_known_institutions,cited_by_count,topics"
    found: dict[str, dict] = {}
    for i in range(0, len(ids), 50):
        chunk = ids[i : i + 50]
        page = fetch(f"{API}/authors?filter=openalex_id:{'|'.join(chunk)}&per-page=50&select={sel}", cache)
        for a in page["results"]:
            found[short(a["id"])] = a
    for aid in ids:  # merged profiles come back under a new ID; a single lookup follows them
        if aid not in found:
            try:
                found[aid] = fetch(f"{API}/authors/{aid}?select={sel}", cache)
            except urllib.error.HTTPError:
                print(f"no OpenAlex record for {aid}; keeping the name from its papers", file=sys.stderr)
    return found


def top_field(author: dict) -> str:
    weight: Counter = Counter()
    for t in author.get("topics") or []:
        weight[t["field"]["display_name"]] += t.get("count", 1)
    return weight.most_common(1)[0][0] if weight else ""


def circle(tid: str, ids: list[str], self_names: set[str], recent_from: int, cache: str | None) -> tuple[dict, dict]:
    seen, papers, names = set(), [], {}
    counted = skipped = 0
    for w in works_of(ids, cache):
        year, title = w.get("publication_year"), re.sub(r"[^a-z0-9]+", "", (w.get("title") or "").lower())
        if not year or not title or title in seen:
            continue
        seen.add(title)
        if len(w["authorships"]) > MAX_AUTHORS:
            skipped += 1
            continue
        counted += 1
        others = set()
        for a in w["authorships"]:
            author = a.get("author") or {}
            if not author.get("id"):
                continue
            aid = short(author["id"])
            if aid in ids:
                continue
            names.setdefault(aid, author.get("display_name") or "")
            others.add(aid)
        papers.append((year, others))

    # Drop profiles that look like the person themselves; merge a co-author's split profiles.
    raw = Counter(a for _, others in papers for a in others)
    canon, best = {}, {}
    for aid, n in raw.most_common():
        nm = names.get(aid, "")
        if initial_key(nm) in self_names and aid not in TREE_OF:
            canon[aid] = None
            continue
        key = TREE_OF.get(aid) or name_key(nm) or aid
        canon[aid] = best.setdefault(key, aid)
    papers = [(y, {canon[a] for a in others if canon.get(a)}) for y, others in papers]

    total, recent = Counter(), Counter()
    for y, others in papers:
        for a in others:
            total[a] += 1
            if y >= recent_from:
                recent[a] += 1
    keep = [a for a, n in total.most_common() if n >= MIN_PAPERS][:TOP]
    keep += [a for a, n in recent.most_common() if n >= MIN_PAPERS][:TOP]
    keep += [a for a in total if a in TREE_OF and TREE_OF[a] != tid]
    members = sorted(dict.fromkeys(keep), key=lambda a: (-total[a], a))
    index = {a: i for i, a in enumerate(members)}
    rows = sorted(([y] + sorted(index[a] for a in others if a in index) for y, others in papers), key=lambda r: r[0])
    years = [y for y, _ in papers]
    entry = {
        "ids": ids,
        "counted": counted,
        "skipped": skipped,
        "first": min(years) if years else None,
        "last": max(years) if years else None,
        "members": members,
        "papers": [r for r in rows if len(r) > 1],
    }
    return entry, {a: names.get(a, "") for a in members}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--cache", help="directory for raw OpenAlex responses, reused on the next run")
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    if args.cache:
        os.makedirs(args.cache, exist_ok=True)

    today = datetime.date.today()
    recent_from = today.year - 9
    centre_details = details(sorted(TREE_OF), args.cache)
    circles, names = {}, {}
    for tid, ids in AUTHORS.items():
        self_names = {initial_key(centre_details.get(a, {}).get("display_name", "")) for a in ids} - {""}
        entry, member_names = circle(tid, ids, self_names, recent_from, args.cache)
        circles[tid] = entry
        names.update(member_names)
        print(f"{tid:13} {entry['counted']:4} papers ({entry['skipped']} large-consortium papers left out), {len(entry['members'])} people", file=sys.stderr)

    wanted = sorted(set(names) | set(TREE_OF))
    info = details(wanted, args.cache)
    people = {}
    for aid in wanted:
        a = info.get(aid) or {}
        inst = (a.get("last_known_institutions") or [{}])[0].get("display_name") or ""
        person = {"name": a.get("display_name") or names.get(aid, ""), "inst": inst, "cites": a.get("cited_by_count") or 0, "field": top_field(a)}
        if aid in TREE_OF:
            person["tree"] = TREE_OF[aid]
        people[aid] = person

    out = {
        "source": "OpenAlex",
        "snapshot": today.isoformat(),
        "recentFrom": recent_from,
        "rules": {"types": TYPES.split("|"), "maxAuthors": MAX_AUTHORS, "minPapers": MIN_PAPERS, "top": TOP},
        "people": people,
        "circles": circles,
    }
    with open(args.out, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"wrote {args.out}: {len(circles)} circles, {len(people)} people, {os.path.getsize(args.out) / 1024:.0f} KB", file=sys.stderr)


if __name__ == "__main__":
    main()
