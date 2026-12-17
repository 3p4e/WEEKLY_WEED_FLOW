"""cultivation_plan.py"""
import json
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

# ── helpers ──────────────────────────────────────────────────────────────────

def d(s):
    """Parse a full YYYY-MM-DD string → datetime.date, else None."""
    if not isinstance(s, str):
        return None
    s = s.strip()
    if len(s) != 10 or s[4] != '-' or s[7] != '-':
        return None
    try:
        return date(int(s[:4]), int(s[5:7]), int(s[8:10]))
    except (ValueError, OverflowError):
        return None

def add(s, n):
    """Shift ISO date string *s* by *n* days; returns ISO string ("" if unparseable)."""
    dt = d(s)
    if dt is None:
        return ""
    return (dt + timedelta(days=int(n))).isoformat()

def num(v):
    """Parse like the JS cpNum: strip whitespace, comma→dot, float; None if not finite."""
    if v is None:
        return None
    s = re.sub(r'\s', '', str(v)).replace(',', '.')
    if not s:
        return None
    try:
        x = float(s)
    except (ValueError, OverflowError):
        return None
    return x if math.isfinite(x) else None

def mk(x):
    """Macedonian part of a bilingual string (before ' | ')."""
    s = x if isinstance(x, str) else str(x)
    return s.split(' | ')[0]

def en(x):
    """English part of a bilingual string (after ' | '), or the whole string."""
    s = x if isinstance(x, str) else str(x)
    parts = s.split(' | ')
    return parts[-1] if len(parts) > 1 else s

def mkof(name):
    """mk for a room name – same as mk but handles the fallback case."""
    return mk(name if name else '?')

_CP_PLANNED = 'Планирано | Planned'
_CP_SIG = ['batch', 'strain', 'plants', 'clones', 'croom', 'cut',
           'veg', 'vroom', 'froom', 'flower', 'harvest', 'clean', 'yexp', 'note']

def cp_kind(r):
    kind = r.get('kind', '') if isinstance(r, dict) else ''
    if re.search(r'клон|clon', kind, re.I):
        return 'c'
    if re.search(r'вег|veg', kind, re.I):
        return 'v'
    if re.search(r'цвет|flow', kind, re.I):
        return 'f'
    return ''

def cp_live(b):
    return not re.search(r'откаж|cancel', b.get('status', '') if isinstance(b, dict) else '', re.I)

def cp_done(b):
    return (re.search(r'собран|harvest', b.get('status', ''), re.I) is not None
            or bool(b.get('aharv')))

def cp_is_planned(b):
    return (b.get('status', _CP_PLANNED) or _CP_PLANNED) == _CP_PLANNED and not b.get('aharv')

def cp_strain(name, S):
    target = str(name or '').strip().lower()
    for s in S:
        if str(s.get('strain', '')).strip().lower() == target:
            return s
    return None

def cp_year_ok(v):
    y = num(v)
    return y is not None and 2000 <= y <= 2100 and _jsround(y) == y

def cp_weekend(s):
    dt = d(s)
    return dt is not None and dt.weekday() >= 5  # 5=Sat, 6=Sun

def cp_avoid_we(rules):
    v = str(rules.get('avoid_we', '') or '')
    return not re.match(r'^\s*(не|no|0|false)\s*(\||$)', v, re.I)

def cp_room_code(name):
    m = re.search(r'[A-Z]\d{2,3}[A-Z]?', str(name or ''))
    if m:
        return m.group(0)
    fb = mkof(name or '?').strip()
    fb = re.sub(r'\s+', '_', fb)
    return fb if fb else '?'

def cp_sig(b):
    import json as _json
    return _json.dumps([str(b.get(k, '') or '').strip() for k in _CP_SIG],
                       ensure_ascii=False, separators=(',', ':'))   # = JSON.stringify

def cp_batch_year(b):
    k = b.get('key', '') or ''
    if re.match(r'^\d{4}-', k):
        return int(k[:4])
    if d(b.get('flower', '')):
        return int(b['flower'][:4])
    return None

def cp_hold(b, rules, rooms, strains):
    if not d(b.get('flower', '')):
        return {'h': b.get('harvest', '') or '', 'e': b.get('clean', '') or b.get('harvest', '') or '', 'est': False}
    h = b['harvest'] if d(b.get('harvest', '')) else (b['aharv'] if d(b.get('aharv', '')) else '')
    est = False
    if not h:
        s = cp_strain(b.get('strain', ''), strains)
        if not s:
            room = next((r for r in (rooms or []) if r.get('name') == b.get('froom', '')), {})
            s = cp_strain(room.get('strain', ''), strains)
        fl_raw = num(s['flower']) if s else 0
        fl = fl_raw if (fl_raw is not None and fl_raw > 0) else max(
            (num(q.get('flower', '')) or 0) for q in (strains or [])) if strains else 0
        if fl > 0:
            h = add(b['flower'], _jsround(fl))
            est = True
    cl = num((rules or {}).get('clean_f'))
    if d(b.get('clean', '')) and (not h or b['clean'] >= h):
        e = b['clean']
    elif h:
        e = add(h, _jsround(cl) if (cl is not None and cl > 0) else 0)
    else:
        e = ''
    return {'h': h, 'e': e, 'est': est}

def cp_vroom(b, V):
    return b.get('vroom', '') or ((V or [{}])[0].get('name', '') if V else '')

def cp_label(b):
    batch = b.get('batch', '')
    if batch:
        return batch
    no = b.get('no', '') or '?'
    return f'Бр. {no} | No. {no}'

def cp_weeks(year):
    """ISO weeks of *year*: from the week containing Jan 4 while ISO year == *year*."""
    jan4 = date(year, 1, 4)
    iso_year, iso_week, _ = jan4.isocalendar()
    out = []
    while iso_year == year:
        out.append(iso_week)
        monday = jan4 - timedelta(days=jan4.weekday()) + timedelta(days=7)
        iso_year, iso_week, _ = monday.isocalendar()
        jan4 = monday
    return out

def _week_monday(week_no, year):
    """Monday of ISO week *week_no* in *year*."""
    jan4 = date(year, 1, 4)
    _, w, _ = jan4.isocalendar()
    return jan4 - timedelta(days=jan4.weekday()) + timedelta(weeks=week_no - w)

def _peak(lst, from_d, to_d, a, b, val):
    peak, at = 0, ''
    if not from_d or not to_d:
        return {'peak': peak, 'at': at}
    cur = d(from_d)
    end = d(to_d)
    while cur <= end:
        ds = cur.isoformat()
        s = 0
        for x in lst:
            xa, xb = x.get(a, ''), x.get(b, '')
            if xa and xb and xa <= ds and ds < xb:
                s += val(x)
        if s > peak:
            peak = s
            at = ds
        cur += timedelta(days=1)
    return {'peak': peak, 'at': at}

def _over(lst, from_d, to_d, a, b, val, cap):
    out = []
    cur = None
    cdt = d(from_d)
    end = d(to_d)
    while cdt <= end:
        ds = cdt.isoformat()
        s = 0
        for x in lst:
            xa, xb = x.get(a, ''), x.get(b, '')
            if xa and xb and xa <= ds and ds < xb:
                s += val(x)
        if s > cap:
            if cur is None:
                cur = {'from': ds, 'to': ds, 'peak': s}
            else:
                cur['to'] = ds
                cur['peak'] = max(cur['peak'], s)
        else:
            if cur is not None:
                out.append(cur)
                cur = None
        cdt += timedelta(days=1)
    if cur is not None:
        out.append(cur)
    return out

# ── prepare (cpData) ────────────────────────────────────────────────────────

def prepare(rules: dict, rooms: list, strains: list, batches: list, default_year: int) -> dict:
    rules = dict(rules) if rules else {}
    if cp_year_ok(rules.get('year')):
        year = int(num(rules['year']))
    elif d(rules.get('start', '')):
        year = int(rules['start'][:4])
    else:
        year = default_year

    prepared_batches = []
    for b in batches:
        if not cp_live(b):
            continue
        b_copy = dict(b)
        if not d(b_copy.get('flower', '')) or (d(b_copy.get('harvest', '')) and d(b_copy.get('clean', ''))):
            prepared_batches.append(b_copy)
            continue
        h_info = cp_hold(b_copy, rules, rooms, strains)
        if h_info['h']:
            b_copy['harvest'] = h_info['h']
            b_copy['clean'] = h_info['e']
            b_copy['_est'] = h_info['est'] and not d(b.get('harvest', ''))
            b_copy['_miss'] = True
        prepared_batches.append(b_copy)

    return {'rules': rules, 'year': year, 'rooms': rooms, 'strains': strains, 'batches': prepared_batches}

# ── split (cpSplit) ─────────────────────────────────────────────────────────

def split(batches: list, year: int, built: bool = True) -> dict:
    legacy = not built
    all_b = list(batches)

    def is_hand(b):
        if b.get('key'):
            return cp_sig(b) != b.get('gen', '')
        if legacy:
            return bool(str(b.get('batch', '') or '').strip())
        return True

    old = [b for b in all_b if cp_is_planned(b) and cp_batch_year(b) == year and not is_hand(b)]
    old_ids = {id(b) for b in old}
    keep = [b for b in all_b if id(b) not in old_ids]
    fixed = [b for b in all_b if cp_is_planned(b) and cp_batch_year(b) == year and is_hand(b)]
    other = [b for b in all_b if cp_is_planned(b) and cp_batch_year(b) != year and cp_live(b)]
    return {'old': old, 'keep': keep, 'fixed': fixed, 'other': other}

# ── build (cpBuild) ─────────────────────────────────────────────────────────

def build(rules: dict, rooms: list, strains: list, batches: list, default_year: int) -> dict:
    rules = dict(rules) if rules else {}
    cp = prepare(rules, rooms, strains, batches, default_year)
    year = cp['year']
    rooms_list = cp['rooms']
    strains_list = cp['strains']
    raw_batches = batches  # raw stored list

    F = [r for r in rooms_list if cp_kind(r) == 'f']
    C = [r for r in rooms_list if cp_kind(r) == 'c']
    V = [r for r in rooms_list if cp_kind(r) == 'v']
    miss = []

    clean_f = num(rules.get('clean_f'))
    avoid = cp_avoid_we(rules)

    if str(rules.get('year', '') or '').strip() and not cp_year_ok(rules.get('year')):
        miss.append(f'година на планот со четири цифри, на пр. {default_year} (Правила на планот) | plan year with four digits, e.g. {default_year} (Plan rules)')
    if not d(rules.get('start', '')):
        miss.append('прв влез во цветање (Правила на планот) | first move into flowering (Plan rules)')
    elif rules['start'][:4] != str(year):
        miss.append(f'прв влез во цветање во годината на планот {year} (Правила на планот) | first move into flowering within the plan year {year} (Plan rules)')
    if clean_f is None or clean_f < 0:
        miss.append('денови за чистење (Правила на планот) | cleaning days (Plan rules)')
    if not F:
        miss.append('цветни соби | flowering rooms')
    if not V:
        miss.append('соба за вегетација | vegetation room')
    if not C:
        miss.append('соба за клонирање | cloning room')

    use = []
    for r in F:
        s = cp_strain(r.get('strain', '') or (strains_list[0] if strains_list else {}).get('strain', ''), strains_list)
        use.append({'r': r, 's': s})

    for entry in use:
        r, s = entry['r'], entry['s']
        cap = num(r.get('cap'))
        if not (cap is not None and cap > 0):
            miss.append(f'капацитет на {mk(r.get("name", "?"))} | capacity of {en(r.get("name", "?")) or r.get("name", "?")}')
        if not s:
            miss.append(f'сорта за {mk(r.get("name", "?"))} (Сорти и траење на фазите) | strain for {en(r.get("name", "?")) or r.get("name", "?")} (Strains and length of the stages)')
        else:
            for k, t in [('clone', 'укоренување | rooting'), ('veg', 'вегетација | vegetation'), ('flower', 'цветање | flowering')]:
                v = num(s.get(k))
                if not (v is not None and v > 0):
                    miss.append(f'{mk(t)}: {s.get("strain", "")} | {en(t)}: {s.get("strain", "")}')

    if miss:
        return {'miss': miss}

    clean_n = _jsround(clean_f)
    stagger_raw = num(rules.get('stagger'))
    if stagger_raw is not None and stagger_raw > 0:
        stagger = _jsround(stagger_raw)
    else:
        total_flower = sum((num(u['s']['flower']) or 0) + clean_f for u in use)
        stagger = max(1, _jsround(total_flower / len(use) / len(use)))

    end = f'{year}-12-31'
    spare = num(rules.get('spare')) or 0

    sp = split(raw_batches, year, built=True)
    old = sp['old']
    keep = sp['keep']
    fixed = sp['fixed']

    live = [b for b in keep if cp_live(b)]

    in_v = [{'vroom': cp_vroom(b, V), 'veg': b['veg'], 'flower': b['flower'], 'n': num(b.get('plants')) or 0}
            for b in live if b.get('veg') and b.get('flower')]
    in_c = [{'croom': b['croom'], 'cut': b['cut'], 'veg': b['veg'], 'n': num(b.get('clones')) or 0}
            for b in live if b.get('croom') and b.get('cut') and b.get('veg')]

    hold_list = []
    for b in live:
        if b.get('froom') and d(b.get('flower', '')):
            h = cp_hold(b, rules, rooms_list, strains_list)
            hold_list.append({'froom': b['froom'], 'a': b['flower'],
                              'z': h['e'] or b['flower'],
                              'h': '' if cp_done(b) else h['h']})

    harv_days = {o['h'] for o in hold_list if o['h']}

    def make(r, s, t):
        plants = _jsround(num(r.get('cap')))
        succ = num(s.get('succ'))
        succ = succ if (succ is not None and succ > 0) else 100
        h = add(t, _jsround(num(s['flower'])))
        v = add(t, -_jsround(num(s['veg'])))
        clones_val = plants * (1 + spare / 100) / (succ / 100)
        yield_v = num(s.get('yield'))
        return {
            'strain': s.get('strain', ''),
            'plants': str(plants),
            'clones': str(math.ceil(clones_val)),
            'croom': '',
            'cut': add(v, -_jsround(num(s.get('clone')))),
            'veg': v,
            'vroom': '',
            'froom': r.get('name', ''),
            'flower': t,
            'harvest': h,
            'clean': add(h, clean_n),
            'status': _CP_PLANNED,
            'yexp': js_str(_jsround(plants * yield_v / 10) / 100) if yield_v is not None else '',
        }

    def clone_room(m):
        n = num(m['clones']) or 0
        load = []
        for r in C:
            filtered = [x for x in in_c if x['croom'] == r.get('name', '')]
            pk = _peak(filtered, m['cut'], add(m['veg'], -1), 'cut', 'veg', lambda x: x['n'])['peak']
            load.append({'r': r, 'p': pk})
        load.sort(key=lambda x: x['p'])
        for item in load:
            c = num(item['r'].get('cap'))
            cap_val = c if c is not None else float('inf')
            if item['p'] + n <= cap_val:
                return {'r': item['r'], 'fits': True}
        return {'r': load[0]['r'], 'fits': False}

    def veg_room(m):
        n = num(m['plants']) or 0
        load = []
        for r in V:
            filtered = [x for x in in_v if x['vroom'] == r.get('name', '')]
            pk = _peak(filtered, m['veg'], add(m['flower'], -1), 'veg', 'flower', lambda x: x['n'])['peak']
            load.append({'r': r, 'p': pk})
        load.sort(key=lambda x: x['p'])
        for item in load:
            c = num(item['r'].get('cap'))
            cap_val = c if c is not None else float('inf')
            if item['p'] + n <= cap_val:
                return {'r': item['r'], 'fits': True}
        return {'r': load[0]['r'], 'fits': False}

    def free_from(room_name, t):
        for _ in range(400):
            k = next((o for o in hold_list if o['froom'] == room_name and o['a'] <= t and t <= o['z']), None)
            if not k:
                break
            t = add(k['z'], 1)
        return t

    slot_no = 0
    next_list = []
    for entry in use:
        r, s = entry['r'], entry['s']
        rname = r.get('name', '')
        if any(o['froom'] == rname and o['a'] < rules['start'] and rules['start'] <= o['z'] for o in hold_list):
            t = free_from(rname, rules['start'])
        else:
            t = add(rules['start'], slot_no * stagger)
            slot_no += 1
        next_list.append({'r': r, 's': s, 't': t})

    add_list = []

    for _guard in range(2000):
        candidates = [x for x in next_list if x['t'] <= end]
        if not candidates:
            break
        candidates.sort(key=lambda x: x['t'])
        q = candidates[0]

        t = q['t']
        m = None
        cr = vr = None
        wait = 0
        cal = 0

        for _i in range(5000):
            if t > end:
                break
            m = make(q['r'], q['s'], t)
            clash = next((k for k in hold_list if k['froom'] == q['r'].get('name', '') and k['a'] <= m['clean'] and t <= k['z']), None)
            if clash:
                t = add(clash['z'], 1)
                m = None
                continue
            if avoid and (cp_weekend(m['harvest']) or m['harvest'] in harv_days):
                t = add(t, 1)
                cal += 1
                m = None
                continue
            cr = clone_room(m)
            vr = veg_room(m)
            v_cap_max = max((num(r.get('cap')) or float('inf')) for r in V) if V else float('inf')
            c_cap_max = max((num(r.get('cap')) or float('inf')) for r in C) if C else float('inf')
            never = (num(m['plants']) or 0) > v_cap_max or (num(m['clones']) or 0) > c_cap_max
            if (vr['fits'] and cr['fits']) or never:
                break
            t = add(t, 1)
            wait += 1
            m = None

        if not m or t > end:
            q['t'] = add(end, 1)
            continue

        m['croom'] = cr['r'].get('name', '')
        m['vroom'] = vr['r'].get('name', '')
        if wait:
            m['wait'] = wait

        notes = []
        if wait:
            notes.append(f'Влезот во цветање е поместен {wait} дена за да има место во вегетација или клонирање. | The move into flowering was moved by {wait} days to make room in vegetation or cloning.')
        if cal:
            notes.append(f'Влезот во цветање е поместен {cal} дена за бербата да биде на работен ден и да не се совпадне со друга берба. | The move into flowering was moved by {cal} days so that the harvest is on a working day and not on the day of another harvest.')
        if notes:
            m['note'] = ' '.join(mk(n) for n in notes) + ' | ' + ' '.join(en(n) for n in notes)

        add_list.append(m)
        in_v.append({'vroom': m['vroom'], 'veg': m['veg'], 'flower': m['flower'], 'n': num(m['plants']) or 0})
        in_c.append({'croom': m['croom'], 'cut': m['cut'], 'veg': m['veg'], 'n': num(m['clones']) or 0})
        hold_list.append({'froom': m['froom'], 'a': m['flower'], 'z': m['clean'], 'h': m['harvest']})
        harv_days.add(m['harvest'])
        q['t'] = add(m['clean'], 1)

    # identity
    used_key = {b['key'] for b in keep if b.get('key')}
    by_key = {}

    def seq_key(lst, key_set):
        n = {}
        srt = sorted(lst, key=lambda b: str(b.get('flower', '') or ''))
        for b in srt:
            rc = cp_room_code(b.get('froom', ''))
            while True:
                n[rc] = n.get(rc, 0) + 1
                k = f'{year}-{rc}-{str(n[rc]).zfill(2)}'
                if k not in used_key and k not in key_set:
                    break
            key_set.add(k)
            b['_k'] = k

    old_key_vals = {b['key'] for b in old if b.get('key')}
    seq_key([b for b in old if not b.get('key')], old_key_vals)

    for b in old:
        bk = b.get('key') or b.pop('_k', '')
        by_key[bk] = b

    seq_key(add_list, set())
    for m in add_list:
        m['key'] = m.pop('_k')

    used_no = {str(b.get('no', '') or '') for b in keep if b.get('no')}
    for m in add_list:
        o = by_key.get(m['key'])
        if o and o.get('id'):
            m['id'] = o['id']
        else:
            m['id'] = None
        if o and o.get('no') and str(o['no']) not in used_no:
            m['no'] = str(o['no'])
            used_no.add(m['no'])

    all_for_nx = list(keep) + list(old)
    nx = max((num(b.get('no')) or 0) for b in all_for_nx) if all_for_nx else 0
    for m in sorted(add_list, key=lambda m: m['flower']):
        if not m.get('no'):
            nx += 1
            m['no'] = js_str(nx)
    for b in keep:
        if not b.get('no'):
            nx += 1
            b['no'] = js_str(nx)

    for m in add_list:
        m['gen'] = cp_sig(m)

    rows = []
    for b in keep:
        rows.append(dict(b))
    for m in add_list:
        row = {'id': m.get('id')}
        for k, v in m.items():
            if k != 'id':
                row[k] = v
        rows.append(row)
    rows.sort(key=lambda b: str(b.get('flower', '') or '9'))

    return {
        'rows': rows,
        'added': len(add_list),
        'kept': len(keep),
        'fixed': len(fixed),
        'stagger': stagger,
        'year': year,
    }

# ── week_events (cpWeekEvents) ──────────────────────────────────────────────

def week_events(batches_prepared: list, rooms: list, monday: str) -> list:
    mon = monday
    sun = add(mon, 6)
    out = []
    v_rooms = [r for r in rooms if cp_kind(r) == 'v']

    for b in batches_prepared:
        lb = cp_label(b)
        code = b.get('batch', '') or ''
        pk_base = b.get('key', '') or b.get('id', '') or b.get('no', '') or ''

        def pk(step):
            return f'cp:{pk_base}:{step}'

        def in_w(datestr):
            return datestr and datestr >= mon and datestr <= sun

        if in_w(b.get('cut', '')):
            out.append({'d': b['cut'], 's': 'Сечење клонови | Take cuttings',
                        'b': lb, 'r': b.get('croom', '') or '', 'p': b.get('clones', ''),
                        'code': code, 'pk': pk('cut')})

        if in_w(b.get('veg', '')):
            vr = cp_vroom(b, v_rooms) or 'Вегетација | Vegetation'
            out.append({'d': b['veg'], 's': 'Во вегетација | Move into vegetation',
                        'b': lb, 'r': vr, 'p': b.get('plants', ''),
                        'code': code, 'pk': pk('veg')})

        if in_w(b.get('flower', '')):
            out.append({'d': b['flower'], 's': 'Во цветање | Move into flowering',
                        'b': lb, 'r': b.get('froom', '') or '', 'p': b.get('plants', ''),
                        'code': code, 'pk': pk('flower')})

        if b.get('_miss'):
            continue

        if in_w(b.get('harvest', '')):
            out.append({'d': b['harvest'], 's': 'Берба | Harvest',
                        'b': lb, 'r': b.get('froom', '') or '', 'p': b.get('plants', ''),
                        'code': code, 'pk': pk('harvest')})

        if b.get('harvest') and b.get('clean') and b['clean'] > b['harvest']:
            a = add(b['harvest'], 1)
            z = b['clean']
            if a <= sun and z >= mon:
                out.append({'d': mon if a < mon else a,
                            'e': sun if z > sun else z,
                            's': 'Чистење на собата | Room cleaning',
                            'b': lb, 'r': b.get('froom', '') or '', 'p': '',
                            'code': code, 'pk': pk('clean')})

    out.sort(key=lambda e: e['d'])
    return out

# ── gantt (cp_gantt) ────────────────────────────────────────────────────────

def gantt(prepared: dict) -> dict:
    year = prepared['year']
    rooms = prepared['rooms']
    batches = prepared['batches']
    weeks = cp_weeks(year)

    F = [r for r in rooms if cp_kind(r) == 'f']
    C = [r for r in rooms if cp_kind(r) == 'c']
    V = [r for r in rooms if cp_kind(r) == 'v']

    def wk_range(week_no):
        mon = _week_monday(week_no, year).isoformat()
        return mon, add(mon, 6)

    rows = []

    for r in C:
        rname = r.get('name', '')
        my = [b for b in batches if b.get('croom', '') == rname]
        cells = []
        for wk_no in weeks:
            m, s = wk_range(wk_no)
            n = len([b for b in my if b.get('cut') and b.get('veg') and b['cut'] <= s and b['veg'] > m])
            cap = num(r.get('cap'))
            over = bool(cap and _peak(my, m, s, 'cut', 'veg', lambda b: num(b.get('clones')) or 0)['peak'] > cap)
            if n:
                cells.append(('!' if over else '') + 'К' + str(n))
            else:
                cells.append('')
        rows.append({'room': rname, 'cells': cells})

    for r in V:
        rname = r.get('name', '')
        my = [b for b in batches if cp_vroom(b, V) == rname]
        cells = []
        for wk_no in weeks:
            m, s = wk_range(wk_no)
            n = len([b for b in my if b.get('veg') and b.get('flower') and b['veg'] <= s and b['flower'] > m])
            cap = num(r.get('cap'))
            over = bool(cap and _peak(my, m, s, 'veg', 'flower', lambda b: num(b.get('plants')) or 0)['peak'] > cap)
            if n:
                cells.append(('!' if over else '') + 'В' + str(n))
            else:
                cells.append('')
        rows.append({'room': rname, 'cells': cells})

    for r in F:
        rname = r.get('name', '')
        my = [b for b in batches if b.get('froom', '') == rname]
        cells = []
        for wk_no in weeks:
            m, s = wk_range(wk_no)
            h = any(b.get('harvest') and m <= b['harvest'] <= s for b in my)
            fl = len([b for b in my if b.get('flower') and b.get('harvest') and b['flower'] <= s and b['harvest'] > m])
            cl = any(b.get('harvest') and b.get('clean') and b['harvest'] < s and b['clean'] >= m for b in my)
            wk2 = [b for b in my if b.get('flower') and b['flower'] <= s and (b.get('clean') or b.get('harvest') or b['flower']) >= m]
            clash = any(
                x['flower'] < y['flower'] and y['flower'] < (x.get('clean') or x.get('harvest') or '')
                for x in wk2 for y in wk2 if x is not y
            )
            if clash:
                cells.append('!Ц')
            elif h:
                cells.append('Б')
            elif fl:
                cells.append('Ц')
            elif cl:
                cells.append('Ч')
            else:
                cells.append('')
        rows.append({'room': rname, 'cells': cells})

    return {'weeks': weeks, 'rows': rows}

# ── month (cp_month) ────────────────────────────────────────────────────────

def month(prepared: dict) -> list:
    year = prepared['year']
    batches = prepared['batches']

    if not batches:
        return []

    rows = []
    for i in range(1, 13):
        rows.append({'m': i, 'cloned': 0, 'clones': 0, 'flower': 0, 'harvests': 0,
                      'plants': 0, 'dry_kg': 0, '_k': f'{year}-{str(i).zfill(2)}'})

    for b in batches:
        cut_k = (b.get('cut') or '')[:7]
        if cut_k.startswith(f'{year}-'):
            r = next((r for r in rows if r['_k'] == cut_k), None)
            if r:
                r['cloned'] += 1
                r['clones'] += num(b.get('clones')) or 0
        flower_k = (b.get('flower') or '')[:7]
        if flower_k.startswith(f'{year}-'):
            r = next((r for r in rows if r['_k'] == flower_k), None)
            if r:
                r['flower'] += 1
        harvest_k = (b.get('harvest') or '')[:7]
        if harvest_k.startswith(f'{year}-'):
            r = next((r for r in rows if r['_k'] == harvest_k), None)
            if r:
                r['harvests'] += 1
                r['plants'] += num(b.get('plants')) or 0
                r['dry_kg'] += num(b.get('yexp')) or 0

    tot = {'cloned': 0, 'clones': 0, 'flower': 0, 'harvests': 0, 'plants': 0, 'dry_kg': 0}
    for r in rows:
        for k in tot:
            tot[k] += r[k]

    out = []
    for r in rows:
        out.append({k: r[k] for k in ['m', 'cloned', 'clones', 'flower', 'harvests', 'plants', 'dry_kg']})
    out.append({'m': 'total', **tot})
    return out

# ── check (cp_check) ────────────────────────────────────────────────────────

def check(prepared: dict, all_batches: list, today: str) -> list:
    rules = prepared['rules']
    year = prepared['year']
    rooms = prepared['rooms']
    strains = prepared['strains']
    batches = prepared['batches']

    result = []

    def chk_add(when, what, todo):
        result.append({'when': str(when) if when is not None else '—',
                        'what': what, 'todo': todo})

    if not rooms or not strains or not d(rules.get('start', '')):
        chk_add('—', '—',
                'Внесете ги правилата, просториите и сортите, па „Направи го годишниот план“. | Enter the rules, rooms and strains, then “Build the annual plan”.')

    from_d = f'{year - 1}-10-01'
    to_d = f'{year + 1}-03-31'

    for r in [r for r in rooms if cp_kind(r) == 'f']:
        my = sorted(
            [b for b in batches if b.get('froom', '') == r.get('name', '') and b.get('flower')],
            key=lambda b: b['flower']
        )
        for i in range(1, len(my)):
            p, n = my[i - 1], my[i]
            busy = p.get('clean') or p.get('harvest') or ''
            if busy and n['flower'] < busy:
                chk_add(
                    n['flower'], mk(r.get('name', '')),
                    f"{cp_label(n)} влегува пред да заврши {'чистењето по' if p.get('clean') else 'бербата на'} {cp_label(p)} ({busy}). | "
                    f"{cp_label(n)} moves in before the {'cleaning after' if p.get('clean') else 'harvest of'} {cp_label(p)} ends ({busy})."
                )
        for b in my:
            cap = num(r.get('cap'))
            plants = num(b.get('plants'))
            if cap and plants is not None and plants > cap:
                chk_add(
                    b['flower'], mk(r.get('name', '')),
                    f"{cp_label(b)}: {b.get('plants', '')} растенија, капацитет {r.get('cap', '')}. | "
                    f"{cp_label(b)}: {b.get('plants', '')} plants, capacity {r.get('cap', '')}."
                )

    V_rooms = [r for r in rooms if cp_kind(r) == 'v']

    for r in [r for r in rooms if cp_kind(r) in ('v', 'c') and not (num(r.get('cap')) is not None and num(r.get('cap')) > 0)]:
        chk_add('—', mk(r.get('name', '')),
                'Капацитетот не е внесен — планот ја смета просторијата за неограничена. Внесете го капацитетот во „Простории и капацитет“. | The capacity is not entered — the plan treats the room as unlimited. Enter the capacity in “Rooms and capacity”.')

    for r in V_rooms:
        cap = num(r.get('cap'))
        if cap:
            filtered = [b for b in batches if cp_vroom(b, V_rooms) == r.get('name', '')]
            for o in _over(filtered, from_d, to_d, 'veg', 'flower', lambda b: num(b.get('plants')) or 0, cap):
                chk_add(
                    f"{o['from']} – {o['to']}", mk(r.get('name', '')),
                    f"До {js_str(o['peak'])} растенија во вегетација, капацитет {cap}. Зголемете го размакот, намалете ги растенијата или скратете ја вегетацијата. | "
                    f"Up to {js_str(o['peak'])} plants in vegetation, capacity {cap}. Widen the gap, lower the plants or shorten vegetation."
                )

    for r in [r for r in rooms if cp_kind(r) == 'c']:
        cap = num(r.get('cap'))
        if cap:
            filtered = [b for b in batches if b.get('croom', '') == r.get('name', '')]
            for o in _over(filtered, from_d, to_d, 'cut', 'veg', lambda b: num(b.get('clones')) or 0, cap):
                chk_add(
                    f"{o['from']} – {o['to']}", mk(r.get('name', '')),
                    f"До {js_str(o['peak'])} клонови, капацитет {cap}. | Up to {js_str(o['peak'])} clones, capacity {cap}."
                )

    for b in batches:
        seq = [('cut', b.get('cut', '')), ('veg', b.get('veg', '')), ('flower', b.get('flower', '')),
               ('harvest', b.get('harvest', '')), ('clean', b.get('clean', ''))]
        have = [x for x in seq if x[1]]

        if len(have) < 5 or b.get('_miss'):
            if b.get('_miss'):
                est_text = 'берба проценета според должината на цветањето на сортата' if b.get('_est') else 'чистење по бербата'
                chk_add(
                    b.get('flower', ''), cp_label(b),
                    f"Недостасуваат датуми. Собата {mk(b.get('froom', ''))} се смета за зафатена до {b.get('clean', '')} "
                    f"({est_text}) — внесете ги бербата и крајот на чистењето. | "
                    f"Dates are missing. The room {en(b.get('froom', '')) or b.get('froom', '')} "
                    f"is counted as taken until {b.get('clean', '')} "
                    f"({'harvest estimated from the flowering length of the strain' if b.get('_est') else 'cleaning after the harvest'}) "
                    f"— enter the harvest and the end of cleaning."
                )
            else:
                chk_add('—', cp_label(b), 'Недостасуваат датуми. | Dates are missing.')

        for i in range(1, len(have)):
            if have[i][1] < have[i - 1][1]:
                chk_add(
                    have[i][1], cp_label(b),
                    'Датумите не се по ред (сечење → вегетација → цветање → берба → чистење). | The dates are not in order (cuttings → vegetation → flowering → harvest → cleaning).'
                )
                break

        if not b.get('croom') and b.get('cut'):
            chk_add(b['cut'], cp_label(b), 'Нема соба за клонирање. | No cloning room.')

        for f_key, k_kind in [('croom', 'c'), ('froom', 'f')]:
            bval = b.get(f_key, '')
            if bval and not any(r.get('name') == bval and cp_kind(r) == k_kind for r in rooms):
                chk_add(
                    b.get('cut') or '—', cp_label(b),
                    f'Просторијата „{mk(bval)}“ не е во листата на простории од тој вид. | The room "{en(bval) or bval}" is not in the room list as that kind.'
                )

        if b.get('vroom') and not any(r.get('name') == b['vroom'] and cp_kind(r) == 'v' for r in rooms):
            chk_add(
                b.get('veg') or '—', cp_label(b),
                'Собата за вегетација не е во листата на простории. | The vegetation room is not in the room list.'
            )

    # working calendar
    todo_batches = [b for b in batches if not cp_done(b) and d(b.get('harvest', '')) and not b.get('_miss')]
    by_day = {}
    if cp_avoid_we(rules):
        for b in todo_batches:
            if cp_weekend(b.get('harvest', '')):
                dt = d(b['harvest'])
                day_name = 'сабота' if dt.weekday() == 5 else 'недела'
                day_name_en = 'Saturday' if dt.weekday() == 5 else 'Sunday'
                chk_add(
                    b['harvest'],
                    f"{cp_label(b)} · {mk(b.get('froom', ''))}",
                    f"Бербата паѓа во {day_name} ({b['harvest']}) — поместете ја на работен ден или договорете работа за викенд. | "
                    f"The harvest falls on a {day_name_en} ({b['harvest']}) — move it to a working day or arrange weekend work."
                )

    for b in todo_batches:
        by_day.setdefault(b.get('harvest', ''), []).append(b)

    for day, lst in by_day.items():
        if len(lst) > 1:
            n_total = sum(num(b.get('plants')) or 0 for b in lst)
            rooms_str = ', '.join(mk(b.get('froom', '')) for b in lst)
            labels = ', '.join(cp_label(b) for b in lst)
            chk_add(
                day, rooms_str,
                f"{len(lst)} берби на ист ден ({day}): {labels} — вкупно {n_total} растенија. Поместете една од нив. | "
                f"{len(lst)} harvests on one day ({day}): {labels} — {n_total} plants in total. Move one of them."
            )

    # fixed batches
    sp = split(all_batches, year, built=True)
    fx = [b for b in sp['fixed'] if cp_live(b)]
    if fx:
        labels = ', '.join(cp_label(b) for b in fx[:12])
        if len(fx) > 12:
            labels += ' …'
        chk_add(
            '—', labels,
            f"{len(fx)} планирани серии за {year} се изменети или внесени рачно: „Направи го годишниот план“ ги остава како што се и ги планира другите околу нив. "
            f"За серијата повторно да се пресмета, избришете го редот и направете го планот. | "
            f"{len(fx)} planned batches of {year} were changed or entered by hand: "
            f"“Build the annual plan” leaves them as they are and plans the others around them. "
            f"To have a batch calculated again, delete its row and build the plan."
        )

    waited = sum(int(num(b.get('wait')) or 0) for b in batches)
    if waited:
        f_count = len([r for r in rooms if cp_kind(r) == 'f'])
        chk_add(
            '—',
            f"{f_count} " + mk('цветни соби | flowering rooms'),
            f"Цветните соби чекаа вкупно {waited} дена празни, затоа што вегетацијата или клонирањето немаа место. "
            f"Поголем капацитет таму значи повеќе берби годишно. | "
            f"The flowering rooms stood empty for {waited} days in total because vegetation or cloning had no space. "
            f"More capacity there means more harvests a year."
        )

    # follow-up
    for b in batches:
        if cp_done(b):
            continue
        st = b.get('status', '') or _CP_PLANNED
        if b.get('harvest') and not b.get('_est') and b['harvest'] < today:
            chk_add(
                b['harvest'],
                f"{cp_label(b)} · {mk(b.get('froom', ''))}",
                "Бербата е помината, а серијата не е означена како собрана — внесете ја реалната берба и приносот. | "
                "The harvest date has passed and the batch is not marked harvested — enter the actual harvest and yield."
            )
        elif b.get('flower') and b['flower'] < today and re.search(r'планир|planned|клон|clon|вегет|veget', st, re.I):
            chk_add(
                b['flower'],
                f"{cp_label(b)} · {mk(b.get('froom', ''))}",
                "Требаше да влезе во цветање — ажурирајте го статусот. | It should have moved into flowering — update the status."
            )
        elif b.get('veg') and b['veg'] < today and re.search(r'планир|planned|клон|clon', st, re.I):
            chk_add(
                b['veg'], cp_label(b),
                "Требаше да влезе во вегетација — ажурирајте го статусот. | It should have moved into vegetation — update the status."
            )
        elif b.get('cut') and b['cut'] < today and re.search(r'планир|planned', st, re.I):
            chk_add(
                b['cut'], cp_label(b),
                "Клоновите требаше да се сечат — ажурирајте го статусот. | The cuttings should have been taken — update the status."
            )

    result.sort(key=lambda r: _when_key(r['when']))
    return result

# ── year_summary (cp_year) ──────────────────────────────────────────────────

def year_summary(prepared: dict) -> list:
    year = prepared['year']
    rooms = prepared['rooms']
    batches = prepared['batches']

    if not batches:
        return []

    y0 = f'{year}-01-01'
    y1 = f'{year}-12-31'
    days = (d(y1) - d(y0)).days + 1

    def in_y(datestr):
        return datestr and datestr >= y0 and datestr <= y1

    hv = [b for b in batches if in_y(b.get('harvest', ''))]

    def total(lst, k):
        return sum(num(b.get(k)) or 0 for b in lst)

    done = [b for b in batches if cp_done(b) and in_y(b.get('aharv', ''))]

    rows = [
        {'a': 'Година на планот (сите редови подолу се за оваа година) | Plan year (every row below is for this year)',
         'v': str(year)},
        {'a': 'Серии што влегуваат во цветање | Batches moving into flowering',
         'v': len([b for b in batches if in_y(b.get('flower', ''))])},
        {'a': 'Берби во годината | Harvests in the year', 'v': len(hv)},
        {'a': 'Растенија за берба | Plants harvested', 'v': total(hv, 'plants')},
        {'a': 'Клонови за сечење | Clones to cut',
         'v': total([b for b in batches if in_y(b.get('cut', ''))], 'clones')},
        {'a': 'Очекувано суво цвеќе (kg) | Expected dry flower (kg)', 'v': total(hv, 'yexp')},
        {'a': 'Просечно берби месечно | Harvests per month on average',
         'v': _r2(len(hv) / 12)},
    ]

    for r in [r for r in rooms if cp_kind(r) == 'f']:
        n = 0
        for b in [b for b in batches if b.get('froom', '') == r.get('name', '') and b.get('flower') and b.get('harvest')]:
            a = b['flower'] if b['flower'] > y0 else y0
            z = b['harvest'] if b['harvest'] < y1 else y1
            if z > a:
                n += (d(z) - d(a)).days
        val = str(_jsround(n / days * 100)) + ' %'
        cap = num(r.get('cap'))
        area = num(r.get('area'))
        if cap and area:
            val += ' · ' + str(_r2(cap / area)) + ' ' + mk('растенија/m² | plants/m²')
        rows.append({
            'a': f"Искористеност: {mk(r.get('name', ''))} | Utilisation: {en(r.get('name', '')) or r.get('name', '')}",
            'v': val,
        })

    rows.append({
        'a': 'Собрани серии (со реален датум) | Batches harvested (with actual date)',
        'v': len(done),
    })

    if done:
        late = [(d(b['aharv']) - d(b['harvest'])).days for b in done if b.get('harvest')]
        if late:
            rows.append({
                'a': 'Просечно отстапување од планираната берба (дена) | Average difference from the planned harvest (days)',
                'v': _r2(sum(late) / len(late)),
            })

        with_yield = [b for b in done if num(b.get('yact')) is not None and num(b.get('yexp')) is not None]
        ex = total(with_yield, 'yexp')
        ac = total(with_yield, 'yact')
        if ex:
            rows.append({
                'a': 'Реален наспроти очекуван принос (собраните) | Actual against expected yield (harvested)',
                'v': f'{_r2(ac)} / {_r2(ex)} kg = {_jsround(ac / ex * 100)} %',
            })

    return rows
