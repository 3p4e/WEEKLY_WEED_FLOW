"""Annual drying and processing plan – pure Python port."""

import math
import re
from datetime import date, timedelta


def _jsround(x):
    """JavaScript Math.round: halves go up (Python's round() goes to the even number)."""
    return math.floor(x + 0.5)


def _r2(x):
    """The workbook's fmtN rounding: two decimals, halves up."""
    return _jsround(x * 100) / 100


def _when_key(w):
    """String(a.w).localeCompare(b.w) for these values: "—" (no date) sorts before the dates."""
    w = str(w)
    return (0 if w.startswith("—") else 1, w)


def js_str(x) -> str:
    """String(x) of a JavaScript number: 6 → "6", 4.5 → "4.5"."""
    if x is None:
        return ""
    return str(int(x)) if float(x) == int(x) else repr(float(x))

# ── helpers ──────────────────────────────────────────────────────────────

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_REPL_CYR = str.maketrans({"С": "C", "Е": "E", "Т": "T"})
_DP_PLANNED = "Планирано | Planned"


def d(s):
    """Return datetime.date for an exact 'YYYY-MM-DD' string, else None."""
    s = s or ""
    if _DATE_RE.match(s):
        return date(int(s[:4]), int(s[5:7]), int(s[8:10]))
    return None


def add(s, n):
    dt = d(s)
    if dt is None:
        return ""
    return (dt + timedelta(days=n)).isoformat()


def num(v):
    """Parse like JS parseFloat after cleanup; return float or None."""
    if v is None:
        return None
    s = str(v).replace(" ", "").replace(",", ".")
    try:
        x = float(s)
    except (ValueError, TypeError):
        return None
    import math
    return x if math.isfinite(x) else None


def mk(x):
    """Macedonian part of a bilingual 'MK | EN' string."""
    x = x or ""
    i = x.find(" | ")
    return x[:i] if i >= 0 else x


def en(x):
    """English part of a bilingual 'MK | EN' string."""
    x = x or ""
    i = x.find(" | ")
    return x[i + 3:] if i >= 0 else x


def _dpDM(s):
    """'DD.MM' from ISO date string, or ''."""
    return s[8:10] + "." + s[5:7] if s else ""


def _dpKind(r):
    kind = r.get("kind") or ""
    if re.search(r"суш|dry", kind, re.I) and not re.search(r"заврш|cur", kind, re.I):
        return "d"
    if re.search(r"заврш|курир|cur", kind, re.I):
        return "k"
    if re.search(r"трим|кастр|trim", kind, re.I):
        return "t"
    if re.search(r"пакув|pack", kind, re.I):
        return "p"
    return ""


def _dpLive(b):
    return not re.search(r"откаж|cancel", b.get("status") or "", re.I)


def _dpDone(b):
    return bool(re.search(r"предаден|handed|магацин|warehouse",
                          b.get("status") or "", re.I))


def _dpStarted(b):
    return (b.get("status") or _DP_PLANNED) != _DP_PLANNED


def _dpYearOK(v):
    y = num(v)
    return y is not None and 2000 <= y <= 2100 and _jsround(y) == y


def _dpWeekend(s):
    dt = d(s)
    return dt is not None and dt.weekday() >= 5  # Sat=5, Sun=6


def _dpDayName(s):
    dt = d(s)
    return "сабота | Saturday" if dt and dt.weekday() == 5 else "недела | Sunday"


def _dpAvoidWe(rules):
    v = str((rules or {}).get("avoid_we") or "")
    return not re.match(r"^\s*(не|no|0|false)\s*(\||$)", v, re.I)


def _dpKey(x):
    if x.get("cref"):
        return "ref:" + x["cref"]
    return (x.get("batch") or "") + "@" + (x.get("harvest") or "")


def _dpFromCult(h):
    return bool(h.get("cref")) or bool(
        re.match(r"^Одгледување|^Cultivation", h.get("src") or ""))


def _dpWhen(iso):
    """Date part only (per instructions)."""
    if not iso or _DATE_RE.match(iso):
        return _dpDM(iso or "") + "." + (iso or "")[:4] if iso else ""
    # try to extract date from longer ISO string
    if len(iso) >= 10 and _DATE_RE.match(iso[:10]):
        return iso[8:10] + "." + iso[5:7] + "." + iso[:4]
    return ""


def _dpDMY(dd, other):
    if not dd:
        return "—"
    if other and other[:4] != dd[:4]:
        return _dpDM(dd) + "." + dd[:4]
    return _dpDM(dd)


def _dpLabel(b):
    no = b.get("no") or "?"
    batch = b.get("batch") or ""
    return batch or f"Бр. {no} | No. {no}"


def _dpRoomSame(a, b):
    def _norm(v):
        return re.sub(r"[СЕТ](?=\d)", lambda m: m.group().translate(_REPL_CYR),
                       str(v or "").strip())
    x, y = _norm(a), _norm(b)
    if not x or not y:
        return False
    cx = (re.search(r"[A-Z]\d{2,3}[A-Z]?", x) or [""])[0]
    cy = (re.search(r"[A-Z]\d{2,3}[A-Z]?", y) or [""])[0]
    if cx and cy:
        return cx == cy
    p, q = mk(x).lower(), mk(y).lower()
    return (p == q or (len(p) > 3 and q.find(p) >= 0) or
            (len(q) > 3 and p.find(q) >= 0))


def _fmt_n(x):
    """Format a number for display (round to 1 decimal if not integer)."""
    if x is None:
        return ""
    if isinstance(x, float) and x == int(x):
        return int(x)
    return x


# ── twins / diff helpers ─────────────────────────────────────────────────

def _dpTwins(H):
    def _t(v):
        return str(v or "").strip().lower()
    out = []
    for m in H:
        if _dpFromCult(m):
            continue
        h = None
        for x in H:
            if not _dpFromCult(x):
                continue
            if x.get("harvest") != m.get("harvest"):
                continue
            if (_t(m.get("batch")) and _t(m.get("batch")) == _t(x.get("batch"))):
                h = x
                break
            if _t(m.get("froom")) and _t(x.get("froom")) and _dpRoomSame(m["froom"], x["froom"]):
                h = x
                break
            if _t(m.get("strain")) and _t(m.get("strain")) == _t(x.get("strain")):
                h = x
                break
        if h:
            out.append({"m": m, "h": h})
    return out


def _dpDiff(b, h):
    out = []

    def _n(v):
        x = num(v)
        return js_str(x) if x is not None else str(v or "").strip()

    if (b.get("harvest") or "") != (h.get("harvest") or ""):
        out.append({"k": "harvest", "from": b.get("harvest") or "",
                     "to": h.get("harvest") or ""})
    if (h.get("froom") or "").strip() and (b.get("froom") or "").strip() != (h.get("froom") or "").strip():
        out.append({"k": "froom", "from": b.get("froom") or "",
                     "to": h.get("froom", "")})
    if _n(b.get("plants")) != _n(h.get("plants")):
        out.append({"k": "plants", "from": _n(b.get("plants")),
                     "to": _n(h.get("plants"))})
    if not _dpStarted(b) and _n(b.get("ykg")) != _n(h.get("ykg")):
        out.append({"k": "ykg", "from": _n(b.get("ykg")),
                     "to": _n(h.get("ykg"))})
    return out


def _dpDiffText(dd):
    k = dd["k"]
    if k == "harvest":
        return (f"бербата е поместена {_dpDMY(dd['from'], dd['to'])} → "
                f"{_dpDMY(dd['to'], dd['from'])} | harvest moved "
                f"{_dpDMY(dd['from'], dd['to'])} → "
                f"{_dpDMY(dd['to'], dd['from'])}")
    if k == "froom":
        return (f"цветната соба е сменета: {mk(dd['from'] or '—')} → "
                f"{mk(dd['to'])} | flowering room changed: "
                f"{en(dd['from']) or dd['from'] or '—'} → "
                f"{en(dd['to']) or dd['to']}")
    if k == "plants":
        return (f"растенија {dd['from'] or '—'} → {dd['to'] or '—'} | "
                f"plants {dd['from'] or '—'} → {dd['to'] or '—'}")
    if k == "ykg":
        return (f"очекувано суво {dd['from'] or '—'} → {dd['to'] or '—'} kg | "
                f"expected dry {dd['from'] or '—'} → {dd['to'] or '—'} kg")
    return ("бербата повеќе не е во датотеката на Одгледување | "
            "the harvest is no longer in the Cultivation file")


def _dpJoin(lst):
    """dpJoin: every Macedonian half, then every English half (en(x) || x)."""
    return "; ".join(mk(x) for x in lst) + " | " + "; ".join(en(x) or x for x in lst)


# ── run / load / over / free helpers ────────────────────────────────────

def _dpRuns(lst):
    my = sorted([x for x in lst if x.get("a") and x.get("b")],
                key=lambda x: x["a"])
    runs = []
    for x in my:
        r = runs[-1] if runs else None
        if r and x["a"] < r["b"]:
            if x["b"] > r["b"]:
                r["b"] = x["b"]
            r["l"].append(x)
        else:
            runs.append({"a": x["a"], "b": x["b"], "l": [x]})
    return runs


def _dpLoad(lst, from_d, to_d, a, b, val):
    if not from_d or not to_d or to_d < from_d:
        return 0
    peak = 0
    day = from_d
    while day <= to_d:
        s = 0
        for x in lst:
            if x.get(a) and x.get(b) and x[a] <= day and day < x[b]:
                s += val(x)
        if s > peak:
            peak = s
        day = add(day, 1)
    return peak


def _dpOver(lst, from_d, to_d, a, b, val, cap):
    out = []
    cur = None
    day = from_d
    while day <= to_d:
        s = 0
        for x in lst:
            if x.get(a) and x.get(b) and x[a] <= day and day < x[b]:
                s += val(x)
        if s > cap:
            if cur is None:
                cur = {"from": day, "to": day, "peak": s}
            else:
                cur["to"] = day
                cur["peak"] = max(cur["peak"], s)
        elif cur is not None:
            out.append(cur)
            cur = None
        day = add(day, 1)
    if cur:
        out.append(cur)
    return out


def _dpFree(lst, room, from_d, to_d):
    return not any(x.get("room") == room and x["from"] < to_d and from_d < x["to"]
                   for x in lst)


def _iso_week(year):
    """Return week numbers (Mon-based) covering *year* as strings."""
    weeks = []
    jan4 = date(year, 1, 4)
    iso = jan4.isocalendar()
    w = iso[1]
    y = iso[0]
    while str(y) == str(year):
        weeks.append(f"{y}-W{w:02d}")
        w += 1
        if w > 52:
            # check if next Monday is still in the same ISO year
            # find Monday of the next week
            dt = jan4 + timedelta(days=(7 - iso[2]) + 1)
            while dt.isocalendar()[1] != w - 53:
                dt += timedelta(days=1)
            break
        # advance to the Monday of this week
        day = jan4 + timedelta(days=(w - iso[1]) * 7 - iso[2] + 1)
        if day.isocalendar()[1] != w:
            break
        if day.year > year or (day.year == year and day.month > 12):
            break
        # check if this week's Monday is still in the same ISO year
        if str(day.isocalendar()[0]) != str(year):
            break
    return weeks


def _week_mon(wk_str):
    """Monday ISO date string for an ISO week string like '2024-W03'."""
    match = re.match(r"(\d{4})-W(\d{2})", wk_str)
    if not match:
        return ""
    y, w = int(match.group(1)), int(match.group(2))
    jan4 = date(y, 1, 4)
    iso = jan4.isocalendar()
    monday = jan4 + timedelta(days=1 - iso[2]) + timedelta(weeks=w - iso[1])
    return monday.isoformat()


# ── public functions ─────────────────────────────────────────────────────

def prepare(rules: dict, rooms: list, harvests: list, batches: list,
            default_year: int) -> dict:
    """Build the dpData structure from already-separated inputs."""
    year = num(rules.get("year")) if _dpYearOK(rules.get("year")) else default_year + 1
    return {
        "rules": rules,
        "year": int(year),
        "rooms": [dict(r) for r in (rooms or [])],
        "harvests": [dict(h) for h in (harvests or []) if d(h.get("harvest"))],
        "batches": [dict(b) for b in (batches or []) if _dpLive(b)],
    }


def build(rules: dict, rooms: list, harvests: list, batches: list,
          default_year: int, only: set | None = None) -> dict:
    """Build (or rebuild) the drying plan."""
    rules = dict(rules)
    rooms = [dict(r) for r in (rooms or [])]
    harvests = [dict(h) for h in (harvests or [])]
    batches = [dict(b) for b in (batches or [])]

    D = [r for r in rooms if _dpKind(r) == "d"]
    K = [r for r in rooms if _dpKind(r) == "k"]
    T = [r for r in rooms if _dpKind(r) == "t"]
    P = [r for r in rooms if _dpKind(r) == "p"]
    miss = []

    year_val = num(rules.get("year"))
    if _dpYearOK(rules.get("year")):
        year = int(year_val)
    else:
        year = default_year + 1

    def _n(k):
        return num(rules.get(k))

    dd = _n("dry_days")
    cd = max(0, _jsround(_n("clean_d") or 0)) if _n("clean_d") is not None else 0
    kd = _n("cure_days")
    td = _n("trim_days")
    pd = _n("pack_days")
    avoid = _dpAvoidWe(rules)
    single = bool(re.match(r"^\s*(да|yes)\s*(\||$)",
                           str(rules.get("dry_single") or ""), re.I))

    if str(rules.get("year") or "").strip() and not _dpYearOK(rules.get("year")):
        miss.append("година на планот со четири цифри (Правила) | plan year with four digits (Rules)")

    for k, t in [("dry_days", "денови сушење со закачување | hang-drying days"),
                 ("cure_days", "денови завршно сушење | curing days"),
                 ("trim_days", "денови кастрење по серија | trimming days per batch"),
                 ("pack_days", "денови пакување по серија | packaging days per batch")]:
        v = _n(k)
        if not (v is not None and v > 0):
            miss.append(f"{mk(t)} (Правила) | {en(t)} (Rules)")

    if not D:
        miss.append("сушара | drying room")
    if not K:
        miss.append("просторија за завршно сушење | curing room")
    if not T:
        miss.append("просторија за кастрење | trimming room")
    if not P:
        miss.append("просторија за пакување | packaging room")

    for r in D:
        v = num(r.get("cap"))
        if not (v is not None and v > 0):
            miss.append(f"капацитет на {mk(r.get('name', ''))} "
                        f"(растенија на закачалки) | capacity of "
                        f"{en(r.get('name')) or r.get('name')} (plants on hangers)")

    if not harvests:
        miss.append("берби (вчитајте ги од датотеката на Одгледување или внесете ги) | "
                    "harvests (load them from the Cultivation file or enter them)")

    if miss:
        return {"miss": miss}

    all_batches = batches  # all existing batches
    keep = [b for b in all_batches
            if _dpStarted(b) or (only and _dpKey(b) not in only)]
    live = [b for b in keep if _dpLive(b)]
    key = _dpKey

    # was: planned batches being made again keep their id/no
    keep_ids = {id(b) for b in keep}
    was = {}
    for b in all_batches:
        if id(b) not in keep_ids:
            was[key(b)] = b

    inD = [{"room": b["droom"], "a": b["dry_in"], "b": b["dry_out"],
            "n": num(b.get("plants")) or 0}
           for b in live if b.get("droom") and b.get("dry_in") and b.get("dry_out")]
    inK = [{"room": b["kroom"], "a": b["dry_out"], "b": b["trim_in"],
            "n": num(b.get("ykg")) or 0}
           for b in live if b.get("kroom") and b.get("dry_out") and b.get("trim_in")]
    inT = [{"room": b["troom"], "from": b["trim_in"], "to": b["trim_out"]}
           for b in live if b.get("troom") and b.get("trim_in") and b.get("trim_out")]
    inP = [{"room": b["proom"], "from": b["pack_in"], "to": b["pack_out"]}
           for b in live if b.get("proom") and b.get("pack_in") and b.get("pack_out")]

    used = {}

    def _use(r):
        used[r["name"]] = used.get(r["name"], 0) + 1

    def _uses(r):
        return used.get(r["name"], 0)

    def _pick(R, lst, a, b, need):
        prev_day = add(b, -1)
        load = []
        for r in R:
            p = _dpLoad([x for x in lst if x["room"] == r["name"]],
                        a, prev_day, "a", "b", lambda x: x["n"])
            cap_val = num(r.get("cap")) or float("inf")
            load.append({"r": r, "p": p})
        # stable sort: can-fit, uses, load
        load.sort(key=lambda x: (
            (0 if x["p"] + need <= (num(x["r"].get("cap")) or float("inf")) else 1),
            _uses(x["r"]),
            x["p"]
        ))
        fit = None
        for x in load:
            if x["p"] + need <= (num(x["r"].get("cap")) or float("inf")):
                fit = x
                break
        if fit:
            return {"r": fit["r"], "fits": True}
        return {"r": load[0]["r"], "fits": False}

    def _cleanOK(room, a, b):
        if not cd:
            return True
        my = [x for x in inD if x["room"] == room]
        # if no batch occupies this day, check cleaning window
        if not any(x["a"] <= a and a < x["b"] for x in my):
            ends = [x["b"] for x in my if x["b"] <= a]
            if ends:
                e = max(ends)
                if a < add(e, cd):
                    return False
        # check next batch not arriving during cleaning
        if not any(x["a"] < b and b < x["b"] for x in my):
            starts = [x["a"] for x in my if x["a"] >= b]
            if starts:
                nx = min(starts)
                if nx < add(b, cd):
                    return False
        return True

    def _pickD(a, b, need):
        prev_day = add(b, -1)
        load = []
        for r in D:
            p = _dpLoad([x for x in inD if x["room"] == r["name"]],
                        a, prev_day, "a", "b", lambda x: x["n"])
            cap_val = num(r.get("cap")) or float("inf")
            cap_ok = (p == 0 if single else True) and p + need <= cap_val
            ok = cap_ok and _cleanOK(r["name"], a, b)
            load.append({"r": r, "p": p, "cap": cap_ok, "ok": ok})
        load.sort(key=lambda x: (
            0 if x["ok"] else 1,
            0 if x["cap"] else 1,
            _uses(x["r"]),
            x["p"]
        ))
        return {"r": load[0]["r"], "fits": load[0]["ok"], "cap": load[0]["cap"]}

    def _slot(R, lst, from_d, days):
        t = from_d
        for i in range(400):
            if avoid and _dpWeekend(t):
                t = add(t, 1)
                continue
            end = add(t, days)
            free_rooms = [x for x in R if _dpFree(lst, x["name"], t, end)]
            if free_rooms:
                free_rooms.sort(key=lambda r: _uses(r))
                return {"r": free_rooms[0], "t": t}
            t = add(t, 1)
        return {"r": R[0], "t": from_d}

    add_list = []
    kept_set = {key(b) for b in keep}
    skip = set()

    for tw in _dpTwins(harvests):
        m, h = tw["m"], tw["h"]
        if kept_set.has(key(m)) and not kept_set.has(key(h)):
            skip.add(id(h))
        else:
            skip.add(id(m))

    sorted_h = sorted(harvests, key=lambda h: h.get("harvest", ""))
    for h in sorted_h:
        if key(h) in kept_set or id(h) in skip or (only and key(h) not in only):
            continue

        plants = num(h.get("plants")) or 0
        kg = num(h.get("ykg")) or 0
        dIn = h["harvest"]
        dOut = add(dIn, _jsround(dd) if dd else 0)

        dr = _pickD(dIn, dOut, plants)

        kOut = add(dOut, _jsround(kd) if kd else 0)
        tr = _slot(T, inT, kOut, _jsround(td) if td else 0)
        tOut = add(tr["t"], _jsround(td) if td else 0)

        kr = _pick(K, inK, dOut, tr["t"], kg)

        pr = _slot(P, inP, tOut, _jsround(pd) if pd else 0)
        pOut = add(pr["t"], _jsround(pd) if pd else 0)

        dt1 = (d(tr["t"]) - d(kOut)).days if d(tr["t"]) and d(kOut) else 0
        dt2 = (d(pr["t"]) - d(tOut)).days if d(pr["t"]) and d(tOut) else 0
        wait = _jsround(dt1) + _jsround(dt2)

        m = {
            "batch": h.get("batch") or "",
            "strain": h.get("strain") or "",
            "plants": js_str(plants) if plants else "",
            "ykg": h.get("ykg") or "",
            "harvest": h["harvest"],
            "droom": dr["r"]["name"],
            "dry_in": dIn,
            "dry_out": dOut,
            "kroom": kr["r"]["name"],
            "cure_out": kOut,
            "troom": tr["r"]["name"],
            "trim_in": tr["t"],
            "trim_out": tOut,
            "proom": pr["r"]["name"],
            "pack_in": pr["t"],
            "pack_out": pOut,
            "status": _DP_PLANNED,
            "froom": h.get("froom") or "",
            "cref": h.get("cref") or "",
            "note": "",
        }

        if not dr["cap"]:
            m["note"] = ("Нема доволно место во сушарите на денот на бербата — "
                         "проверете го капацитетот. | Not enough room in the drying "
                         "rooms on the harvest day — check the capacity.")
        elif not dr["fits"]:
            m["note"] = (f"Нема сушара што е слободна и исчистена на денот на "
                         f"бербата (чистење {cd} дена по празнење) — поместете ја "
                         f"бербата или скратете го чистењето. | No drying room is "
                         f"free and cleaned on the harvest day (cleaning takes "
                         f"{cd} days after unloading) — move the harvest or "
                         f"shorten the cleaning.")
        elif wait > 0:
            m["note"] = (f"Чека {wait} дена на слободна просторија и работен ден "
                         f"за кастрење или пакување (останува во завршно сушење). | "
                         f"Waits {wait} days for a free room and a working day for "
                         f"trimming or packaging (stays in curing).")

        o = was.get(key(h))
        if o:
            m["id"] = o.get("id")
            m["no"] = o.get("no")

        [dr["r"], kr["r"], tr["r"], pr["r"]]
        for r in [dr["r"], kr["r"], tr["r"], pr["r"]]:
            _use(r)
        add_list.append(m)
        inD.append({"room": m["droom"], "a": dIn, "b": dOut, "n": plants})
        inK.append({"room": m["kroom"], "a": dOut, "b": m["trim_in"], "n": kg})
        inT.append({"room": m["troom"], "from": m["trim_in"], "to": m["trim_out"]})
        inP.append({"room": m["proom"], "from": m["pack_in"], "to": m["pack_out"]})

    # assign numbers
    usedNo = {str(b.get("no") or "") for b in keep if b.get("no")}
    nx = max((num(b.get("no")) or 0 for b in all_batches), default=0)
    for m in add_list:
        if m.get("no") and str(m["no"]) not in usedNo:
            usedNo.add(str(m["no"]))
        else:
            m["no"] = ""
    for m in add_list:
        if not m.get("no"):
            nx += 1
            m["no"] = js_str(nx)

    result_rows = keep + [dict(m) for m in add_list]
    # assign id for new rows
    for m_row in result_rows:
        if "id" not in m_row:
            m_row["id"] = None

    result_rows.sort(key=lambda x: str(x.get("harvest") or "9"))

    return {"added": len(add_list), "kept": len(keep), "rows": result_rows}


def load_from_cultivation(harvests: list, batches: list, cult_rows: list,
                          src: str) -> dict:
    """Import cultivation rows and reconcile with existing harvests/batches."""
    harvests = [dict(h) for h in (harvests or [])]
    batches = [dict(b) for b in (batches or [])]

    def _s(v):
        return str(v) if v is not None else ""

    def _dt(v):
        return v if (isinstance(v, str) and d(v)) else ""

    mine = [h for h in harvests if not _dpFromCult(h)]
    prev = [h for h in harvests if _dpFromCult(h)]

    got = []
    for r in cult_rows:
        if not r or not isinstance(r, dict):
            continue
        if re.search(r"откаж|cancel", r.get("status") or "", re.I):
            continue
        h_date = _dt(r.get("aharv")) or _dt(r.get("harvest"))
        if not h_date:
            continue
        no_val = _s(r.get("no"))
        got.append({
            "id": None,
            "no": no_val,
            "batch": _s(r.get("batch")) or f"Одг. бр. {no_val}",
            "strain": _s(r.get("strain")),
            "plants": _s(r.get("plants")),
            "froom": _s(r.get("froom")),
            "harvest": h_date,
            "ykg": _s(r.get("yact") or r.get("yexp")),
            "cref": _s(r.get("key")),
            "src": src,
        })

    # relink
    gotRef = {g["cref"] for g in got if g.get("cref")}
    prevRef = {p["cref"] for p in prev if p.get("cref")}
    relink = {}
    taken = set()
    for p in prev:
        if p.get("cref") and p["cref"] not in gotRef:
            free = [g for g in got
                    if g.get("cref") and g["cref"] not in prevRef
                    and g["cref"] not in taken
                    and g.get("froom") == p.get("froom")]
            cand = [g for g in free if g.get("harvest") == p.get("harvest")]
            if len(cand) != 1:
                cand = [g for g in free if g.get("no") and g["no"] == p.get("no")]
            if len(cand) == 1:
                relink[p["cref"]] = cand[0]["cref"]
                taken.add(cand[0]["cref"])

    for b in batches:
        if b.get("cref") and b["cref"] in relink:
            b["cref"] = relink[b["cref"]]
    for p in prev:
        if p.get("cref") and p["cref"] in relink:
            p["cref"] = relink[p["cref"]]

    pOf = {}
    for p in prev:
        if p.get("cref"):
            pOf[p["cref"]] = p
    for g in got:
        if g.get("cref") and g["cref"] in pOf:
            g["id"] = pOf[g["cref"]].get("id")

    redo = set()
    changes = []
    open_changes = []

    def _lbl(b, g):
        l = _dpLabel(b)
        t = f"Одг. бр. {g['no']}" if (g and g.get("no")) else ""
        return f"{l} ({t})" if (t and t not in l) else l

    for g in got:
        if not g.get("cref"):
            continue
        for b in batches:
            if not _dpLive(b) or b.get("cref") != g["cref"]:
                continue
            if _dpStarted(b) and (not b.get("batch") or
                                  re.match(r"^Одг\.\s*бр\.", b.get("batch", ""))):
                b["batch"] = g["batch"]
            if _dpDone(b):
                continue
            df = _dpDiff(b, g)
            st = _dpStarted(b)
            if not df and (st or (b.get("batch") == g.get("batch") and
                                   (b.get("strain") or "") == g.get("strain"))):
                continue
            if not st:
                redo.add(_dpKey(b))
            for dd in df:
                ch = {"label": _lbl(b, g), "cref": g["cref"], "k": dd["k"],
                      "from": dd["from"], "to": dd["to"], "at": g["harvest"],
                      "applied": not st}
                changes.append(ch)
                if st:
                    open_changes.append(ch)

    # gone handling
    gone = [p for p in prev if p.get("cref") and p["cref"] not in gotRef]
    dropped = 0
    for p in gone:
        for b in batches:
            if (not _dpLive(b) or b.get("cref") != p.get("cref") or
                    _dpDone(b)):
                continue
            st = _dpStarted(b)
            ch = {"label": _lbl(b, p), "cref": p["cref"], "k": "gone",
                  "from": b.get("harvest") or "", "to": "",
                  "at": b.get("harvest") or "", "applied": not st}
            changes.append(ch)
            if st:
                open_changes.append(ch)
            else:
                b["_drop"] = 1
                dropped += 1

    if dropped:
        batches = [b for b in batches if not b.get("_drop")]

    all_harvests = mine + got
    all_harvests.sort(key=lambda x: x.get("harvest", ""))

    twins = _dpTwins(all_harvests)

    return {
        "harvests": all_harvests,
        "batches": batches,
        "redo": redo,
        "changes": changes,
        "open": open_changes,
        "dropped": dropped,
        "twins": twins,
    }


def week_events(batches_prepared: list, monday: str) -> list:
    """Events for one week starting from *monday* (ISO date string)."""
    sun = add(monday, 6)

    def inW(day):
        return day and day >= monday and day <= sun

    out = []
    for b in batches_prepared:
        if not _dpLive(b):
            continue
        lb = _dpLabel(b)
        code = b.get("batch") or ""
        kg = f"{b['ykg']} kg" if b.get("ykg") else ""
        pk = lambda st: f"dp:{b.get('cref') or b.get('id') or b.get('no') or ''}:{st}"

        if inW(b.get("dry_in")):
            out.append({
                "d": b["dry_in"],
                "s": "Прием од одгледување и закачување за сушење | "
                     "Receive from Cultivation and hang for drying",
                "b": lb, "r": b.get("droom") or "",
                "p": f"{b['plants']} {mk('растенија | plants')}" if b.get("plants") else "",
                "code": code, "pk": pk("hang"),
            })
        if inW(b.get("dry_out")):
            out.append({
                "d": b["dry_out"],
                "s": "Симнување од сушење во завршно сушење | "
                     "Take down from drying into curing",
                "b": lb, "r": b.get("kroom") or "",
                "p": kg, "code": code, "pk": pk("down"),
            })
        if (b.get("trim_in") and b.get("trim_out") and
                b["trim_in"] <= sun and add(b["trim_out"], -1) >= monday):
            out.append({
                "d": monday if b["trim_in"] < monday else b["trim_in"],
                "e": sun if add(b["trim_out"], -1) > sun else add(b["trim_out"], -1),
                "s": "Кастрење | Trimming",
                "b": lb, "r": b.get("troom") or "",
                "p": kg, "code": code, "pk": pk("trim"),
            })
        if (b.get("pack_in") and b.get("pack_out") and
                b["pack_in"] <= sun and add(b["pack_out"], -1) >= monday):
            out.append({
                "d": monday if b["pack_in"] < monday else b["pack_in"],
                "e": sun if add(b["pack_out"], -1) > sun else add(b["pack_out"], -1),
                "s": "Пакување | Packaging",
                "b": lb, "r": b.get("proom") or "",
                "p": kg, "code": code, "pk": pk("pack"),
            })
        if inW(b.get("pack_out")):
            out.append({
                "d": b["pack_out"],
                "s": "Предавање во магацин (карантин) | "
                     "Hand over to the warehouse (quarantine)",
                "b": lb, "r": "",
                "p": kg, "code": code, "pk": pk("hand"),
            })

    out.sort(key=lambda x: x["d"])
    return out


def gantt(prepared: dict) -> dict:
    """Return week list and room-row gantt data."""
    year = prepared["year"]
    rooms = prepared["rooms"]
    batches = prepared["batches"]

    # the ISO weeks of the plan year (week 1 holds 4 January, the last one 28 December)
    weeks = [f"{year}-W{w:02d}" for w in range(1, date(year, 12, 28).isocalendar()[1] + 1)]

    span = {
        "d": ("droom", "dry_in", "dry_out", "Д"),
        "k": ("kroom", "dry_out", "trim_in", "З"),
        "t": ("troom", "trim_in", "trim_out", "Т"),
        "p": ("proom", "pack_in", "pack_out", "П"),
    }

    rows = []
    for r in rooms:
        kind = _dpKind(r)
        if not kind:
            continue
        f, a, z, L = span[kind]
        my = [b for b in batches if b.get(f) == r["name"] and b.get(a) and b.get(z)]
        cap = num(r.get("cap"))
        row = {"room": r["name"], "cells": []}
        for wk in weeks:
            m = _week_mon(wk)
            s = add(m, 6)
            n = len([b for b in my if b.get(a) and b.get(z) and b[a] <= s and b[z] > m])
            over = False
            if kind in ("d", "k") and cap:
                items = [{"a": b[a], "b": b[z],
                          "n": (num(b.get("plants")) if kind == "d" else num(b.get("ykg"))) or 0}
                         for b in my if b.get(a) and b.get(z)]
                pk = _dpLoad(items, m, s, "a", "b", lambda x: x["n"])
                over = pk > cap
            cell = ""
            if n:
                cell = ("!" if over else "") + L + (str(n) if n > 1 else "")
            row["cells"].append(cell)
        rows.append(row)

    return {"weeks": [int(w[6:]) for w in weeks], "rows": rows}


def month(prepared: dict) -> list:
    """Return 13 monthly dicts (12 months + total)."""
    year = prepared["year"]
    batches = prepared["batches"]
    harvests = prepared["harvests"]

    rows = []
    for i in range(12):
        prefix = f"{year}-{str(i + 1).zfill(2)}"
        rows.append({"_k": prefix, "m": i + 1, "harvests": 0,
                     "plants": 0, "dry_kg": 0, "packed": 0, "handed_kg": 0})

    def _at(date_str):
        if not date_str:
            return None
        for r in rows:
            if date_str.startswith(r["_k"]):
                return r
        return None

    for h in harvests:
        r = _at(h.get("harvest"))
        if r:
            r["harvests"] += 1
            r["plants"] += num(h.get("plants")) or 0
            r["dry_kg"] += num(h.get("ykg")) or 0

    for b in batches:
        r = _at(b.get("pack_out"))
        if r:
            r["packed"] += 1
            dry_v = num(b.get("dry"))
            r["handed_kg"] += dry_v if dry_v is not None else (num(b.get("ykg")) or 0)

    T = {"harvests": 0, "plants": 0, "dry_kg": 0, "packed": 0, "handed_kg": 0}
    for r in rows:
        for k in T:
            T[k] += r[k]

    out = []
    for r in rows:
        out.append({
            "m": r["m"],
            "harvests": r["harvests"],
            "plants": r["plants"],
            "dry_kg": _r2(r["dry_kg"]),
            "packed": r["packed"],
            "handed_kg": _r2(r["handed_kg"]),
        })
    out.append({
        "m": "total",
        "harvests": T["harvests"],
        "plants": T["plants"],
        "dry_kg": _r2(T["dry_kg"]),
        "packed": T["packed"],
        "handed_kg": _r2(T["handed_kg"]),
    })

    if not harvests and not batches:
        return []
    return out


def check(prepared: dict, changes: list, today: str) -> list:
    """Return list of issues/warnings."""
    rules = prepared["rules"]
    year = prepared["year"]
    rooms = prepared["rooms"]
    batches = prepared["batches"]
    harvests = prepared["harvests"]

    rows = []

    def _add(w, r, p):
        rows.append({"when": w, "what": r, "todo": p})

    cd = max(0, _jsround(num(rules.get("clean_d")) or 0)) if num(rules.get("clean_d")) is not None else 0
    from_d = f"{year - 1}-10-01"
    to_d = f"{year + 1}-03-31"

    if not rooms or not harvests:
        _add("—", "—",
             "Внесете ги правилата и просториите, вчитајте ги бербите "
             "од Одгледување, па „Направи го планот“. | Enter the rules and "
             "rooms, load the harvests from Cultivation, then "
             "“Build the plan”.")

    for r in rooms:
        kind = _dpKind(r)
        if kind in ("d", "k"):
            v = num(r.get("cap"))
            if not (v is not None and v > 0):
                _add("—", mk(r.get("name", "")),
                     "Капацитетот не е внесен — планот ја смета просторијата "
                     "за неограничена. Внесете го капацитетот во „Простории и "
                     "капацитет“. | The capacity is not entered — the plan "
                     "treats the room as unlimited. Enter the capacity in "
                     "“Rooms and capacity”.")

    # cleaning conflicts
    if cd:
        for r in rooms:
            if _dpKind(r) != "d":
                continue
            runs = _dpRuns(
                [{"a": b["dry_in"], "b": b["dry_out"], "x": b}
                 for b in batches
                 if b.get("droom") == r["name"] and b.get("dry_in") and b.get("dry_out")]
            )
            for i in range(1, len(runs)):
                if runs[i]["a"] < add(runs[i - 1]["b"], cd):
                    batch_label = _dpLabel(runs[i]["l"][0]["x"])
                    _add(runs[i]["a"], mk(r["name"]),
                         f"{batch_label} се закачува на {_dpDM(runs[i]['a'])}, "
                         f"а собата е испразнета на {_dpDM(runs[i-1]['b'])} и "
                         f"се чисти {cd} дена (до "
                         f"{_dpDM(add(runs[i-1]['b'], cd - 1))}). Чистењето "
                         f"бара празна соба: изберете друга сушара или "
                         f"поместете. | {batch_label} is hung on "
                         f"{_dpDM(runs[i]['a'])}, but the room is emptied on "
                         f"{_dpDM(runs[i-1]['b'])} and is cleaned for {cd} "
                         f"days (until {_dpDM(add(runs[i-1]['b'], cd - 1))}). "
                         f"Cleaning needs an empty room: choose another "
                         f"drying room or move it.")

    # drying room overcapacity
    for r in rooms:
        if _dpKind(r) != "d":
            continue
        cap = num(r.get("cap"))
        if not cap:
            continue
        items = [{"a": b.get("dry_in"), "b": b.get("dry_out"),
                  "n": num(b.get("plants")) or 0}
                 for b in batches if b.get("droom") == r["name"]]
        for o in _dpOver(items, from_d, to_d, "a", "b", lambda x: x["n"], cap):
            _add(f"{o['from']} – {o['to']}", mk(r["name"]),
                 f"До {js_str(o['peak'])} растенија закачени, капацитет {r['cap']}. "
                 f"Бербата не може да чека: зголемете го капацитетот за "
                 f"закачување или поместете ја бербата. | Up to {js_str(o['peak'])} "
                 f"plants hanging, capacity {r['cap']}. A harvest cannot "
                 f"wait: add hanging capacity or move the harvest.")

    # curing room overcapacity
    for r in rooms:
        if _dpKind(r) != "k":
            continue
        cap = num(r.get("cap"))
        if not cap:
            continue
        items = [{"a": b.get("dry_out"), "b": b.get("trim_in"),
                  "n": num(b.get("ykg")) or 0}
                 for b in batches if b.get("kroom") == r["name"]]
        for o in _dpOver(items, from_d, to_d, "a", "b", lambda x: x["n"], cap):
            _add(f"{o['from']} – {o['to']}", mk(r["name"]),
                 f"До {_fmt_n(o['peak'])} kg во завршно сушење, капацитет "
                 f"{r['cap']} kg. | Up to {_fmt_n(o['peak'])} kg in curing, "
                 f"capacity {r['cap']} kg.")

    # single-batch room overlaps
    for f, a, z in [("troom", "trim_in", "trim_out"),
                     ("proom", "pack_in", "pack_out")]:
        for r in rooms:
            my = sorted(
                [b for b in batches if b.get(f) == r["name"] and b.get(a) and b.get(z)],
                key=lambda b: b[a])
            for j in range(1, len(my)):
                if my[j][a] < my[j - 1][z]:
                    _add(my[j][a], mk(r["name"]),
                         f"{_dpLabel(my[j])} и {_dpLabel(my[j-1])} се во "
                         f"собата во исто време (една серија одеднаш). | "
                         f"{_dpLabel(my[j])} and {_dpLabel(my[j-1])} are in "
                         f"the room at the same time (one batch at a time).")

    # room names not in list
    names = {r["name"] for r in rooms}
    for b in batches:
        for f in ("droom", "kroom", "troom", "proom"):
            if b.get(f) and b[f] not in names:
                _add(b.get("dry_in") or "—", _dpLabel(b),
                     f'Просторијата „{mk(b[f])}“ не е во листата на '
                     f'простории. | The room “'
                     f'{en(b[f]) or b[f]}” is not in the room list.')

    # twins
    known = {_dpKey(b) for b in batches}
    twins = _dpTwins(harvests)
    twin_set = set()
    for tw in twins:
        m, h = tw["m"], tw["h"]
        twin_set.add(id(m))
        twin_set.add(id(h))
        both = _dpKey(m) in known and _dpKey(h) in known
        froom_info = mk(h.get("froom") or "") or h.get("strain") or ""
        froom_en = en(h.get("froom") or "") or h.get("froom") or h.get("strain") or ""
        _add(m.get("harvest", ""),
             f"{m.get('batch') or '—'} / {h.get('batch') or '—'}",
             f'Рачно внесената берба „{m.get("batch") or "—"}“ и бербата '
             f'од Одгледување „{h.get("batch") or "—"}“ ({froom_info}, '
             f'{_dpDM(h.get("harvest", ""))}) изгледаат како иста берба. '
             f'{"Во планот се двете — избришете ја едната серија и едниот ред." if both else "Во планот влегува само една."} '
             f'Избришете го едниот ред во „Берби од одгледување“; ако се '
             f'различни берби, внесете ја цветната соба на рачниот ред. | '
             f'The harvest entered by hand “{m.get("batch") or "—"}” '
             f'and the harvest from Cultivation “'
             f'{h.get("batch") or "—"}” ({froom_en}, '
             f'{_dpDM(h.get("harvest", ""))}) look like the same harvest. '
             f'{"Both are in the plan — delete one batch and one row." if both else "Only one goes into the plan."} '
             f'Delete one of the two rows in “Harvests from '
             f'Cultivation”; if they are different harvests, enter the '
             f'flowering room on the row entered by hand.')

    for h in harvests:
        if _dpKey(h) not in known and id(h) not in twin_set:
            _add(h.get("harvest", ""), h.get("batch") or "—",
                 "Бербата не е во планот — „Направи го планот“. | "
                 "The harvest is not in the plan — “Build the plan”.")

    # harvest vs batch differences
    hBy = {}
    for h in harvests:
        if h.get("cref"):
            hBy[h["cref"]] = h

    for b in batches:
        if not b.get("cref") or _dpDone(b):
            continue
        h = hBy.get(b["cref"])
        if not h:
            if changes:
                started_note = (" — серијата е започната: проверете со "
                                "Одгледување" if _dpStarted(b) else
                                " — „Направи го планот“ ја отстранува")
                started_note_en = (" — the batch has started: check with "
                                   "Cultivation" if _dpStarted(b) else
                                   " — “Build the plan” removes it")
                _add(b.get("dry_in") or b.get("harvest") or "—", _dpLabel(b),
                     f"Бербата повеќе не е во датотеката на Одгледување "
                     f"(откажана или избришана){started_note}. | The harvest "
                     f"is no longer in the Cultivation file (cancelled or "
                     f"removed){started_note_en}.")
            continue
        df = _dpDiff(b, h)
        if not df:
            continue
        tx = _dpJoin([_dpDiffText(dd) for dd in df])
        _add(h.get("harvest", ""), _dpLabel(b),
             f"Одгледување: {mk(tx)}. "
             f'{"Серијата е започната и не е сменета — усогласете ги датумите рачно или договорете со Одгледување." if _dpStarted(b) else "Планираната серија уште не е усогласена — „Направи го планот“."} | '
             f'Cultivation: {en(tx)}. '
             f'{"The batch has started and was not changed — correct the dates by hand or agree with Cultivation." if _dpStarted(b) else "The planned batch is not yet in line — “Build the plan”."}')

    # changes from last load
    for x in (changes or []):
        if not x.get("applied"):
            continue
        gone_note = ("планираната серија е отстранета" if x.get("k") == "gone"
                     else "планираната серија е пресметана одново")
        gone_note_en = ("the planned batch was removed" if x.get("k") == "gone"
                        else "the planned batch was calculated again")
        _add(x.get("at") or "—", x.get("label") or "—",
             f"Вчитување: {mk(_dpDiffText(x))} — {gone_note}. | "
             f"Load: {en(_dpDiffText(x))} — {gone_note_en}.")

    # weekend events
    todo_batches = [b for b in batches if not _dpDone(b)]
    if _dpAvoidWe(rules):
        for b in todo_batches:
            st = b.get("status") or _DP_PLANNED
            if d(b.get("dry_in")) and _dpWeekend(b.get("dry_in")) and \
                    re.search(r"планир|planned", st, re.I):
                _add(b["dry_in"], _dpLabel(b),
                     f'Бербата и закачувањето паѓаат во '
                     f'{mk(_dpDayName(b["dry_in"]))} '
                     f'({_dpDM(b["dry_in"])}) — договорете со Одгледување '
                     f'друг ден или работа за викенд. | The harvest and '
                     f'hanging fall on a '
                     f'{en(_dpDayName(b["dry_in"]))} '
                     f'({_dpDM(b["dry_in"])}) — agree another day with '
                     f'Cultivation or arrange weekend work.')
            if d(b.get("pack_in")) and _dpWeekend(b.get("pack_in")) and \
                    not re.search(r"пакув|pack", st, re.I):
                _add(b["pack_in"], _dpLabel(b),
                     f'Пакувањето почнува во '
                     f'{mk(_dpDayName(b["pack_in"]))} '
                     f'({_dpDM(b["pack_in"])}) — поместете го на работен ден. | '
                     f'Packaging starts on a '
                     f'{en(_dpDayName(b["pack_in"]))} '
                     f'({_dpDM(b["pack_in"])}) — move it to a working day.')

    # multiple harvests on one day
    byDay = {}
    for b in todo_batches:
        if (d(b.get("harvest")) and
                re.search(r"планир|planned", b.get("status") or _DP_PLANNED, re.I)):
            byDay.setdefault(b["harvest"], []).append(b)
    for day in sorted(byDay):
        l = byDay[day]
        if len(l) > 1:
            n = js_str(sum(num(b.get("plants")) or 0 for b in l))
            _add(day, ", ".join(mk(b.get("droom") or "") for b in l),
                 f"{len(l)} берби на ист ден ({_dpDM(day)}): "
                 f"{', '.join(_dpLabel(b) for b in l)} — вкупно {n} "
                 f"растенија за закачување. Договорете со Одгледување да се "
                 f"раздвојат. | {len(l)} harvests on one day ({_dpDM(day)}): "
                 f"{', '.join(_dpLabel(b) for b in l)} — {n} plants to hang "
                 f"in total. Agree with Cultivation to separate them.")

    # date order / past-due
    for b in batches:
        seq = [b.get("dry_in"), b.get("dry_out"), b.get("trim_in"),
               b.get("trim_out"), b.get("pack_in"), b.get("pack_out")]
        for i in range(1, len(seq)):
            if i and seq[i] and seq[i - 1] and seq[i] < seq[i - 1]:
                _add(b.get("dry_in") or "—", _dpLabel(b),
                     "Датумите не се по ред. | The dates are not in order.")
                break

        if _dpDone(b):
            continue
        st = b.get("status") or _DP_PLANNED
        if b.get("pack_out") and b["pack_out"] < today:
            _add(b["pack_out"], _dpLabel(b),
                 "Предавањето во магацин требаше да заврши — ажурирајте "
                 "го статусот. | The hand-over to the warehouse is past due "
                 "— update the status.")
        elif (b.get("dry_out") and b["dry_out"] < today and
              re.search(r"планир|planned|сушење|drying", st, re.I) and
              not re.search(r"завршно|curing|кастр|trim|пакув|pack", st, re.I)):
            _add(b["dry_out"], _dpLabel(b),
                 "Сушењето требаше да заврши — ажурирајте го статусот. | "
                 "Drying should have finished — update the status.")
        elif (b.get("dry_in") and b["dry_in"] < today and
              re.search(r"планир|planned", st, re.I)):
            _add(b["dry_in"], _dpLabel(b),
                 "Серијата требаше да биде примена за сушење — ажурирајте "
                 "го статусот. | The batch should have been received for "
                 "drying — update the status.")

    rows.sort(key=lambda x: _when_key(x["when"]))
    return rows
