"""Generate the opt-in Katubedda demo network (katubedda_demo.sql).

Real:      road routes and building positions (OpenStreetMap extract, ODbL).
Synthetic: every electrical asset, rating, load, telemetry value and customer.
           This is NOT utility data.

Standard library only and deterministic: the same input gives the same SQL.

    python database/demo/generate_katubedda_demo.py
"""

from __future__ import annotations

import heapq
import json
import math
import random
import uuid
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAMESPACE = uuid.UUID("6b1d7c1e-0000-4000-8000-67726964780a")
RNG = random.Random(20261224)

GSS_ID = "10000000-0000-0000-0000-000000000001"  # from migration 002
SURVEYOR_ID = "00000000-0000-0000-0000-000000000003"  # from migration 002
GSS = (79.8902, 6.7966)  # near Katubedda Junction / Galle Road, outside UoM
SEED_GSS = (79.8997, 6.7969)  # position in migration 002, restored by the remove script

LAT0 = 6.796
M_LAT = 110_574.0
M_LON = 111_320.0 * math.cos(math.radians(LAT0))

MV_SPAN = 36.0  # target spans; rule R-MAX-SPAN-45M allows 45 m
LV_SPAN = 32.0
LV_REACH = 210.0  # metres of 400 V line from a transformer
DT_SPACING = 170.0
ADMD = 0.4  # same factor as fn_transformer_loading

# code -> (road-side offset in metres, route waypoints in build order).
# Each route grows out of the tree already built, so every feeder stays radial.
# A waypoint shared by two feeders is where they meet at a normally-open tie.
TIE_WEST = (79.8893, 6.7893)
TIE_NORTH = (79.8882, 6.8015)
FEEDERS = {
    "F01": (4.0, [(79.88858, 6.79738), (79.8866, 6.7915), TIE_WEST, TIE_NORTH, (79.8936, 6.7935)]),
    "F02": (-4.0, [(79.9050, 6.7951), (79.9100, 6.7953), (79.9091, 6.8001), (79.9101, 6.7931), (79.9035, 6.8030)]),
    "F03": (4.0, [(79.9007, 6.7950), (79.9011, 6.7913), (79.8968, 6.7912), TIE_WEST, (79.8989, 6.7887), (79.9045, 6.7862)]),
    "F05": (-4.0, [(79.9020, 6.7987), (79.8999, 6.8000), (79.8978, 6.8035), (79.8935, 6.8010), TIE_NORTH]),
}
TIES = [("ABS-T01", "F01", "F03", TIE_WEST), ("ABS-T02", "F05", "F01", TIE_NORTH)]

# (name, lon, lat, tariff, priority, critical, contract kVA). Loads are invented and
# each is placed on the building nearest the closest transformer, not its true address.
LANDMARKS = [
    ("University of Moratuwa", 79.9005, 6.7965, "COMMERCIAL", "STANDARD", False, 600),
    ("ATI Katubedda", 79.8958, 6.7975, "COMMERCIAL", "STANDARD", False, 120),
    ("Rawathawatta Nursing Home", 79.8898, 6.7925, "COMMERCIAL", "HIGH_PRIORITY_HOSPITAL", True, 90),
    ("Lakshapathiya Medical Centre", 79.8968, 6.8015, "COMMERCIAL", "HIGH_PRIORITY_HOSPITAL", True, 75),
    ("Moratumulla Maternity Clinic", 79.8995, 6.7893, "COMMERCIAL", "HIGH_PRIORITY_HOSPITAL", True, 60),
    ("Kospalana Water Pumping Station", 79.9105, 6.7950, "INDUSTRIAL", "HIGH_PRIORITY_WATER_PUMP", True, 110),
    ("Katubedda Water Booster Pump House", 79.8925, 6.7970, "INDUSTRIAL", "HIGH_PRIORITY_WATER_PUMP", True, 80),
    ("Moratumulla Timber Mills", 79.9030, 6.7880, "INDUSTRIAL", "STANDARD", False, 150),
    ("Deniya Road Furniture Works", 79.9095, 6.7940, "INDUSTRIAL", "STANDARD", False, 110),
    ("Gangarama Temple Hall", 79.8925, 6.7912, "RELIGIOUS", "STANDARD", False, 25),
    ("Bodhirukkarama Temple", 79.9075, 6.7985, "RELIGIOUS", "STANDARD", False, 20),
    ("St. Anthony's Church Hall", 79.8878, 6.7990, "RELIGIOUS", "STANDARD", False, 20),
]

SURNAMES = (
    "Perera Fernando Silva De_Silva Mendis Peiris Dias Cooray Gunawardena Jayasinghe Wickramasinghe "
    "Bandara Rajapaksha Dissanayake Senanayake Karunaratne Weerasinghe Liyanage Amarasekara Ranasinghe "
    "Samarawickrama Gamage Hettiarachchi Kumara Wijesekara Rodrigo Abeysekara Nanayakkara Salgado Soysa "
    "Ekanayake Herath Pathirana Jayawardena Munasinghe Alwis Thilakaratne Sivakumar Rajendran Nazeer"
).split()
SHOPS = (
    "Hardware,Grocery,Pharmacy,Bakery,Tailors,Auto Parts,Furniture,Textiles,Communication,"
    "Book Shop,Restaurant,Salon,Tyre Centre,Electricals"
).split(",")

Point = tuple[float, float]


def xy(p) -> Point:
    return ((p[0] - GSS[0]) * M_LON, (p[1] - GSS[1]) * M_LAT)


def lonlat(p: Point) -> Point:
    return (round(GSS[0] + p[0] / M_LON, 7), round(GSS[1] + p[1] / M_LAT, 7))


def dist(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def edge(a: Point, b: Point) -> frozenset:
    return frozenset((a, b))


def uid(code: str) -> str:
    return str(uuid.uuid5(NAMESPACE, code))


# --------------------------------------------------------------------------
# Road graph
# --------------------------------------------------------------------------
source = json.loads((HERE / "katubedda_osm.json").read_text(encoding="utf-8"))
graph: dict[Point, dict[Point, float]] = defaultdict(dict)
highway: dict[frozenset, str] = {}
for road in source["roads"]:
    line = [xy(p) for p in road["line"]]
    for a, b in zip(line, line[1:]):
        if a != b:
            graph[a][b] = graph[b][a] = dist(a, b)
            highway[edge(a, b)] = road["highway"]


def reachable(start: Point) -> set[Point]:
    seen, stack = {start}, [start]
    while stack:
        for nxt in graph[stack.pop()]:
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


connected = reachable(min(graph, key=lambda n: dist(n, xy((79.9007, 6.7950)))))


def snap(p) -> Point:
    return min(connected, key=lambda n: dist(n, xy(p)))


def grow(sources, cost, limit=math.inf, goal=None):
    """Dijkstra from many sources; returns (parent, distance, owning source)."""
    best = {s: 0.0 for s in sources}
    parent: dict[Point, Point | None] = {s: None for s in sources}
    owner = {s: s for s in sources}
    heap = [(0.0, s) for s in sources]
    heapq.heapify(heap)
    done = set()
    while heap:
        d, node = heapq.heappop(heap)
        if node in done:
            continue
        done.add(node)
        if node == goal:
            break
        for nxt, length in graph[node].items():
            c = cost(node, nxt, length)
            if c is not None and d + c < best.get(nxt, limit):
                best[nxt] = d + c
                parent[nxt] = node
                owner[nxt] = owner[node]
                heapq.heappush(heap, (d + c, nxt))
    return parent, best, owner


# --------------------------------------------------------------------------
# Asset builders
# --------------------------------------------------------------------------
poles: dict[str, dict] = {}
spans: list[dict] = []
switches: list[dict] = []
transformers: list[dict] = []
meters: list[dict] = []
feeder_lines: dict[str, list[Point]] = {}
counters: dict[str, int] = defaultdict(int)


def add_pole(feeder: str, pos: Point, lv: bool) -> str:
    prefix = f"{feeder}-{'L' if lv else 'P'}"
    counters[prefix] += 1
    code = f"{prefix}{counters[prefix]:03d}"
    roll = RNG.random()
    if lv:
        kind, height = ("WOODEN", 8.3) if roll < 0.18 else ("SPUN_CONCRETE", 8.3)
    else:
        kind, height = ("TUBULAR_STEEL", 11.0) if roll < 0.06 else ("SPUN_CONCRETE", 11.0)
    roll = RNG.random()
    status = "NEEDS_REPLACEMENT" if roll < 0.02 else "DAMAGED" if roll < 0.05 else "GOOD"
    poles[code] = dict(feeder=feeder, pos=pos, kind=kind, height=height, status=status, lv=lv)
    return code


def add_span(feeder: str, a: str, b: str, lv: bool) -> None:
    conductor = "BARE_ALL_ALUMINIUM"
    if lv:
        conductor = "ABC_70MM" if counters[f"{feeder}-L"] % 3 else "ABC_50MM"
    spans.append(dict(feeder=feeder, a=a, b=b, level="400V_LV" if lv else "11kV", conductor=conductor))


def add_switch(code: str, pole: str, kind: str, amps: int, state: str = "CLOSED") -> None:
    switches.append(dict(code=code, pole=pole, kind=kind, amps=amps, state=state))


def along(line: list[Point], s: float) -> tuple[Point, Point]:
    """Point and unit direction at arc length s."""
    for a, b in zip(line, line[1:]):
        length = dist(a, b)
        if s <= length or b is line[-1]:
            t = min(1.0, s / length)
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        s -= length
    raise ValueError("empty line")


def string_line(feeder, line, start_code, span, offset, lv) -> list[str]:
    """Plant evenly spaced road-side poles along a road and connect them."""
    total = sum(dist(a, b) for a, b in zip(line, line[1:]))
    count = max(1, math.ceil(total / span))
    codes = [start_code]
    for i in range(1, count + 1):
        s = total * i / count
        pos, _ = along(line, s)
        before, _ = along(line, max(0.0, s - 6))
        after, _ = along(line, min(total, s + 6))
        norm = dist(before, after) or 1.0
        nx, ny = -(after[1] - before[1]) / norm, (after[0] - before[0]) / norm
        code = add_pole(feeder, (pos[0] + nx * offset, pos[1] + ny * offset), lv)
        add_span(feeder, codes[-1], code, lv)
        codes.append(code)
    return codes


def plant_tree(feeder, root, root_code, children, stops, span, offset, lv):
    """Walk a radial road tree, planting poles; returns road node -> pole code."""
    at = {root: root_code}
    chains = []
    stack = [root]
    while stack:
        node = stack.pop()
        for child in sorted(children.get(node, ())):
            line = [node, child]
            while len(children.get(line[-1], ())) == 1 and line[-1] not in stops:
                line.append(children[line[-1]][0])
            if lv and sum(dist(a, b) for a, b in zip(line, line[1:])) < 14 and not children.get(line[-1]):
                continue  # ignore stubs too short to need a pole
            codes = string_line(feeder, line, at[node], span, offset, lv)
            at[line[-1]] = codes[-1]
            chains.append((node, codes))
            stack.append(line[-1])
    return at, chains


# --------------------------------------------------------------------------
# 1. Route the 11 kV feeders over the roads
# --------------------------------------------------------------------------
used: dict[frozenset, str] = {}
trees = {}
for feeder, (_, stops) in FEEDERS.items():
    root = snap(GSS)
    parent: dict[Point, Point | None] = {root: None}

    def mv_cost(a, b, length):
        weight = {"trunk": 0.8, "primary": 0.8, "tertiary": 0.9}.get(highway[edge(a, b)], 1.25)
        return length * weight * (2.5 if used.get(edge(a, b), feeder) != feeder else 1)


    for stop in stops:
        goal = snap(stop)
        if goal in parent:
            continue
        branch, _, _ = grow(list(parent), mv_cost, goal=goal)
        node = goal
        while node not in parent:
            previous = branch[node]
            parent[node] = previous
            used[edge(node, previous)] = feeder
            node = previous
    children = defaultdict(list)
    for node, previous in parent.items():
        if previous is not None:
            children[previous].append(node)
    trees[feeder] = (root, parent, children)

# --------------------------------------------------------------------------
# 2. Choose transformer sites where side roads leave the 11 kV route
# --------------------------------------------------------------------------
LV_ROADS = {"tertiary", "unclassified", "residential", "living_street"}


def lv_cost(a, b, length):
    return None if edge(a, b) in used or highway[edge(a, b)] not in LV_ROADS else length


buildings = [xy((lon, lat)) for lon, lat, _ in source["buildings"]]
sites: dict[Point, str] = {}
for feeder, (root, parent, children) in trees.items():
    tie_nodes = {snap(t[3]) for t in TIES}
    order, queue = [], [root]
    while queue:
        node = queue.pop(0)
        order.append(node)
        queue.extend(children[node])
    # Junctions first, then fill long gaps.
    for need_side_road in (True, False):
        for node in order:
            if node in tie_nodes or dist(node, root) < 60:
                continue
            side = any(lv_cost(node, n, 1) is not None for n in graph[node])
            if need_side_road and not side:
                continue
            gap = DT_SPACING if need_side_road else DT_SPACING * 1.35
            if all(dist(node, s) >= gap for s in sites) and sum(dist(node, b) < 80 for b in buildings) >= 12:
                sites[node] = feeder

# --------------------------------------------------------------------------
# 3. Plant 11 kV poles, switchgear and transformers
# --------------------------------------------------------------------------
node_pole: dict[tuple[str, Point], str] = {}
for index, (feeder, (root, parent, children)) in enumerate(trees.items()):
    offset = FEEDERS[feeder][0]
    # Gantry beside the substation, then the first road pole.
    gantry = add_pole(feeder, (6.0 * index - 9.0, -8.0), lv=False)
    poles[gantry].update(kind="LATTICE", height=12.0, status="GOOD")
    first_child = children[root][0]
    ux, uy = first_child[0] - root[0], first_child[1] - root[1]
    n = math.hypot(ux, uy)
    first = add_pole(feeder, (root[0] - uy / n * offset + index * 1.5, root[1] + ux / n * offset), lv=False)
    # The substation sits back from the road: bridge the gap with evenly spaced poles.
    start, end = poles[gantry]["pos"], poles[first]["pos"]
    hops = math.ceil(dist(start, end) / MV_SPAN)
    last = gantry
    for h in range(1, hops):
        mid = add_pole(feeder, tuple(s + (e - s) * h / hops for s, e in zip(start, end)), lv=False)
        add_span(feeder, last, mid, lv=False)
        last = mid
    add_span(feeder, last, first, lv=False)
    stops = {node for node, f in sites.items() if f == feeder}
    at, chains = plant_tree(feeder, root, first, children, stops, MV_SPAN, offset, lv=False)
    for node, code in at.items():
        node_pole[(feeder, node)] = code
    add_switch(f"AR-{feeder}", first, "AUTO_RECLOSER", 630)

    downstream = defaultdict(list)
    for s in spans:
        if s["feeder"] == feeder:
            downstream[s["a"]].append(s["b"])

    def depth_first(code):
        best = [code]
        for nxt in downstream[code]:
            path = [code] + depth_first(nxt)
            if len(path) > len(best):
                best = path
        return best

    main_line = depth_first(gantry)
    feeder_lines[feeder] = [poles[c]["pos"] for c in main_line]
    for k, part in enumerate((0.35, 0.68), start=1):
        add_switch(f"LBS-{feeder}-{k}", main_line[int(len(main_line) * part)], "LOAD_BREAK_SWITCH", 400)
    laterals = 0
    for node, codes in chains:
        if codes[0] in main_line and codes[1] not in main_line:
            laterals += 1
            add_switch(f"DDLO-{feeder}-{laterals}", codes[1], "DDLO_FUSE", 100)

for code, a, b, where in TIES:
    a_pole, b_pole = node_pole[(a, snap(where))], node_pole[(b, snap(where))]
    if dist(poles[a_pole]["pos"], poles[b_pole]["pos"]) < 6:  # both feeders on the same kerb
        x, y = poles[b_pole]["pos"]
        poles[a_pole]["pos"] = (x + 8.0, y)
    add_span(a, a_pole, b_pole, lv=False)
    add_switch(code, a_pole, "AIR_BREAK_SWITCH", 400, "OPEN")

# --------------------------------------------------------------------------
# 4. Low-voltage lines along the side roads
# --------------------------------------------------------------------------
lv_parent, _, lv_owner = grow(list(sites), lv_cost, limit=LV_REACH)
lv_children: dict[Point, dict] = defaultdict(lambda: defaultdict(list))
for node, previous in lv_parent.items():
    if previous is not None:
        lv_children[lv_owner[node]][previous].append(node)

serial = defaultdict(int)
for node, feeder in sites.items():
    serial[feeder] += 1
    root_code = node_pole[(feeder, node)]
    lv_at_start = len(poles)
    plant_tree(feeder, node, root_code, lv_children[node], set(), LV_SPAN, 3.0, lv=True)
    transformers.append(
        dict(
            code=f"DT-{feeder[1:]}{serial[feeder]:02d}",
            pole=root_code,
            feeder=feeder,
            pos=poles[root_code]["pos"],
            taps=[root_code] + list(poles)[lv_at_start:],
        )
    )

# --------------------------------------------------------------------------
# 5. Customers on real buildings, then size each transformer for its load
# --------------------------------------------------------------------------
supply = [(poles[c]["pos"], i) for i, t in enumerate(transformers) for c in t["taps"]]
nearby: dict[int, list] = defaultdict(list)
for b in buildings:
    d, i = min((dist(b, p), i) for p, i in supply)
    if 6 < d < 42:
        nearby[i].append((d, b))

landmark_loads: dict[int, list] = defaultdict(list)
for landmark in LANDMARKS:
    p = xy(landmark[1:3])
    i = min(range(len(transformers)), key=lambda k: dist(p, transformers[k]["pos"]))
    landmark_loads[i].append(landmark)

main_road_points = [
    n for e, h in highway.items() if h in ("trunk", "primary") for n in e
]


def household() -> tuple[str, str, float]:
    name = f"{RNG.choice('ABCDGHIJKLMNPRSTUW')}. {RNG.choice('ABCDGHJKLMNPRSTW')}. {RNG.choice(SURNAMES).replace('_', ' ')}"
    return name, "DOMESTIC", RNG.choices([3.0, 5.0, 7.0, 10.0, 15.0], [12, 34, 34, 15, 5])[0]


def shop() -> tuple[str, str, float]:
    return f"{RNG.choice(SURNAMES).replace('_', ' ')} {RNG.choice(SHOPS)}", "COMMERCIAL", RNG.choice([10.0, 15.0, 20.0, 30.0])


RATINGS = (100.0, 160.0, 250.0, 400.0, 630.0)
# Target utilisation: mostly healthy, a few hot and a few overloaded sites.
SPECIAL = {3: 0.88, 7: 1.12, 12: 0.85, 17: 1.07, 22: 0.93, 28: 0.83, 33: 1.18}
UNBALANCED = {5, 17, 26}

for i, t in enumerate(transformers):
    homes = [b for _, b in sorted(nearby[i])]
    # Bulk customers take the buildings closest to the transformer.
    homes.sort(key=lambda b: dist(b, t["pos"]))
    premises = [homes.pop(0) for _ in landmark_loads[i]]
    RNG.shuffle(homes)
    homes = homes[: RNG.randint(18, 30)]
    customers = []
    for (name, _, _, tariff, priority, critical, kva), pos in zip(landmark_loads[i], premises):
        customers.append([name, tariff, priority, critical, float(kva), pos])
    for b in homes:
        by_main_road = any(dist(b, p) < 35 for p in main_road_points)
        name, tariff, kva = shop() if by_main_road and RNG.random() < 0.5 else household()
        customers.append([name, tariff, "STANDARD", False, kva, b])

    target = SPECIAL.get(i, RNG.uniform(0.38, 0.70))
    demand = sum(c[4] for c in customers) * ADMD
    rated = min(RATINGS, key=lambda r: abs(demand / r - target))
    # Close the gap with standard contract sizes on existing customers.
    adjustable = [c for c in customers if c[2] == "STANDARD" and c[1] in ("DOMESTIC", "COMMERCIAL") and c[4] <= 30]
    for _ in range(400):
        gap = target * rated / ADMD - sum(c[4] for c in customers)
        if abs(gap) < 4 or not adjustable:
            break
        c = RNG.choice(adjustable)
        sizes = [3.0, 5.0, 7.0, 10.0, 15.0] if c[1] == "DOMESTIC" else [10.0, 15.0, 20.0, 30.0]
        k = sizes.index(c[4]) + (1 if gap > 0 else -1)
        if 0 <= k < len(sizes):
            c[4] = sizes[k]
    demand = sum(c[4] for c in customers) * ADMD
    amps = demand * 1000 / (math.sqrt(3) * 415)
    spread = 0.24 if i in UNBALANCED else RNG.uniform(0.02, 0.08)
    t.update(
        rated=rated,
        load=demand,
        amps=(round(amps * (1 + spread), 1), round(amps * (1 - spread * 0.7), 1), round(amps * (1 - spread * 0.3), 1)),
        oil=round(41 + 30 * (demand / rated) ** 1.4 + RNG.uniform(-2, 2), 1),
        pf=round(RNG.uniform(0.88, 0.97), 2),
        maker=RNG.choice(["Lanka Transformers Limited (LTL)", "Lanka Transformers Limited (LTL)", "ABB", "Siemens"]),
        year=RNG.randint(2004, 2024),
    )
    for name, tariff, priority, critical, kva, pos in customers:
        meters.append(
            dict(no=f"MTR-{10001 + len(meters)}", acc=f"ACC-{20001 + len(meters)}", dt=t["code"], name=name,
                 tariff=tariff, priority=priority, critical=critical, kva=kva, pos=pos)
        )

# --------------------------------------------------------------------------
# 6. Self-check, then write SQL
# --------------------------------------------------------------------------
span_lengths = [dist(poles[s["a"]]["pos"], poles[s["b"]]["pos"]) for s in spans]
assert max(span_lengths) <= 45.0, f"span over 45 m: {max(span_lengths):.1f}"
incoming = defaultdict(int)
for s in spans:
    incoming[s["b"]] += 1
tie_ends = {node_pole[(b, snap(w))] for _, _, b, w in TIES}
assert all(incoming[c] <= (2 if c in tie_ends else 1) for c in poles), "network is not radial"
assert len({s["pole"] for s in switches if s["state"] == "OPEN"}) == len(TIES)


def q(value) -> str:
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (int, float)):
        return repr(value)
    return "'" + value.replace("'", "''") + "'"


def point(p: Point) -> str:
    lon, lat = lonlat(p)
    return f"ST_SetSRID(ST_MakePoint({lon}, {lat}), 4326)"


def line_sql(points: list[Point]) -> str:
    text = ", ".join("{} {}".format(*lonlat(p)) for p in points)
    return f"ST_GeomFromText('LINESTRING({text})', 4326)"


out = [
    "-- GridX opt-in demo data: Katubedda 11 kV / 400 V network.",
    "-- GENERATED by generate_katubedda_demo.py - do not edit by hand.",
    "-- Roads and building positions (c) OpenStreetMap contributors, ODbL 1.0.",
    "-- All electrical assets, loads, telemetry and customers are synthetic, not utility data.",
    "-- Needs migrations 001 and 002. Additive and safe to run twice. Remove with katubedda_demo_remove.sql.",
    "",
    "BEGIN;",
    "SET LOCAL search_path TO public, extensions;",
]


def insert(table: str, columns: str, rows: list[str], conflict: str) -> None:
    out.append(f"\nINSERT INTO {table} ({columns}) VALUES")
    out.append(",\n".join(f"({r})" for r in rows))
    out.append(f"ON CONFLICT ({conflict}) DO NOTHING;")


out.append(f"\nUPDATE substations SET geom = ST_SetSRID(ST_MakePoint({GSS[0]}, {GSS[1]}), 4326) WHERE id = {q(GSS_ID)};")

insert("feeders", "id, substation_id, code, voltage_kv, max_capacity_amps, status, geom",
       [f"{q(uid(f))}, {q(GSS_ID)}, {q('11kV-' + f)}, 11.0, 400.0, 'ENERGIZED', {line_sql(p)}" for f, p in feeder_lines.items()], "code")
insert("poles", "id, code, feeder_id, pole_type, height_meters, status, surveyor_id, geom",
       [f"{q(uid(c))}, {q(c)}, {q(uid(p['feeder']))}, {q(p['kind'])}, {p['height']}, {q(p['status'])}, {q(SURVEYOR_ID)}, {point(p['pos'])}" for c, p in poles.items()], "code")

out.append("\n-- length_meters is computed from geometry, never typed in.")
out.append("INSERT INTO conductors (id, code, feeder_id, start_pole_id, end_pole_id, voltage_level, conductor_type, length_meters, geom)")
out.append("SELECT v.id::uuid, 'SPAN-' || a.code || '-' || b.code, v.feeder_id::uuid, a.id, b.id, v.level::voltage_level_enum,")
out.append("       v.conductor::conductor_type_enum, ST_Distance(a.geom::geography, b.geom::geography), ST_MakeLine(a.geom, b.geom)")
out.append("FROM (VALUES")
out.append(",\n".join(
    f"({q(uid('SPAN' + s['a'] + s['b']))}, {q(uid(s['feeder']))}, {q(s['a'])}, {q(s['b'])}, {q(s['level'])}, {q(s['conductor'])})" for s in spans))
out.append(") AS v (id, feeder_id, a_code, b_code, level, conductor)")
out.append("JOIN poles a ON a.code = v.a_code JOIN poles b ON b.code = v.b_code\nON CONFLICT (code) DO NOTHING;")

insert("switches", "id, code, pole_id, switch_type, rated_current_amps, normal_state, current_state, geom",
       [f"{q(uid(s['code']))}, {q(s['code'])}, {q(uid(s['pole']))}, {q(s['kind'])}, {s['amps']}, {q(s['state'])}, {q(s['state'])}, {point(poles[s['pole']]['pos'])}" for s in switches], "code")
insert("transformers", "id, code, pole_id, feeder_id, rated_kva, phase_a_amps, phase_b_amps, phase_c_amps, oil_temp_celsius, power_factor, telemetry_updated_at, manufacturer, year_installed, geom",
       [f"{q(uid(t['code']))}, {q(t['code'])}, {q(uid(t['pole']))}, {q(uid(t['feeder']))}, {t['rated']}, {t['amps'][0]}, {t['amps'][1]}, {t['amps'][2]}, {t['oil']}, {t['pf']}, CURRENT_TIMESTAMP, {q(t['maker'])}, {t['year']}, {point(t['pos'])}" for t in transformers], "code")
insert("meters", "id, meter_no, account_no, transformer_id, customer_name, tariff_category, priority_level, contract_demand_kva, is_critical, geom",
       [f"{q(uid(m['no']))}, {q(m['no'])}, {q(m['acc'])}, {q(uid(m['dt']))}, {q(m['name'])}, {q(m['tariff'])}, {q(m['priority'])}, {m['kva']}, {q(m['critical'])}, {point(m['pos'])}" for m in meters], "meter_no")

candidates = [c for c, p in poles.items() if not p["lv"]]
conflicts = []
for k, code in enumerate(RNG.sample(candidates, 6), start=1):
    angle, shift = RNG.uniform(0, 2 * math.pi), RNG.uniform(3.6, 9.5)
    x, y = poles[code]["pos"]
    conflicts.append(
        f"({q(uid(f'CONF-DEMO-{k}'))}, {q(f'CONF-DEMO-{k:02d}')}, {q(code)}, {point((x + shift * math.cos(angle), y + shift * math.sin(angle)))}, {round(RNG.uniform(0.3, 1.4), 2)})")
out.append("\n-- Survey conflicts: field position is 3.6-9.5 m from the recorded pole.")
out.append("INSERT INTO spatial_conflicts (id, conflict_code, asset_type, asset_id, asset_code, feeder_code, pole_id, surveyor_id, legacy_geom, field_geom, discrepancy_meters, accuracy_meters)")
out.append(f"SELECT v.id::uuid, v.code, 'POLE', p.id, p.code, f.code, p.id, {q(SURVEYOR_ID)}, p.geom, v.field_geom, ST_Distance(p.geom::geography, v.field_geom::geography), v.accuracy")
out.append("FROM (VALUES\n" + ",\n".join(conflicts) + "\n) AS v (id, code, pole_code, field_geom, accuracy)")
out.append("JOIN poles p ON p.code = v.pole_code JOIN feeders f ON f.id = p.feeder_id\nON CONFLICT (conflict_code) DO NOTHING;")
out.append("\nCOMMIT;\n")
(HERE / "katubedda_demo.sql").write_text("\n".join(out), encoding="ascii", newline="\n")

ids = ", ".join(q(uid(f)) for f in FEEDERS)
(HERE / "katubedda_demo_remove.sql").write_text(
    "-- GENERATED. Removes the demo feeders and everything attached to them, and puts GSS-KATUBEDDA back at its 002 position.\n"
    "BEGIN;\n"
    "SET LOCAL search_path TO public, extensions;\n"
    "DELETE FROM spatial_conflicts WHERE conflict_code LIKE 'CONF-DEMO-%';\n"
    f"DELETE FROM conductors WHERE feeder_id IN ({ids});\n"
    f"DELETE FROM feeders WHERE id IN ({ids});\n"
    f"UPDATE substations SET geom = ST_SetSRID(ST_MakePoint({SEED_GSS[0]}, {SEED_GSS[1]}), 4326) WHERE id = {q(GSS_ID)};\n"
    "COMMIT;\n", encoding="ascii", newline="\n")

print(f"feeders {len(FEEDERS)}, poles {len(poles)} ({sum(p['lv'] for p in poles.values())} LV), spans {len(spans)}, "
      f"switches {len(switches)}, transformers {len(transformers)}, meters {len(meters)}, conflicts {len(conflicts)}")
print(f"span length {min(span_lengths):.1f}-{max(span_lengths):.1f} m")
for t in transformers:
    n = sum(m["dt"] == t["code"] for m in meters)
    print(f"  {t['code']} {t['rated']:>5.0f} kVA {t['load'] / t['rated'] * 100:5.1f}% {n:3d} customers {len(t['taps']):2d} taps")
