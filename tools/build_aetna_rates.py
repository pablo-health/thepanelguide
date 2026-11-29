#!/usr/bin/env python3
"""Build aetna-rates/index.html from the aggregates in data/aetna-2026-11/.

    python3 tools/build_aetna_rates.py

The page is static: charts are plain HTML and CSS, so nothing loads but the
page itself and the site's Cloudflare Web Analytics beacon (no cookies).
The JSON files are aggregates only (medians and ranges). The build refuses
to show any row resting on fewer than MIN_PRACTICES practices.
"""

from __future__ import annotations

import json
import math
from collections.abc import Sequence
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "aetna-2026-11"
OUT = ROOT / "aetna-rates" / "index.html"

MIN_PRACTICES = 9
OFFER = "https://pablo.health/independence?src=panelguide-rates"
OFFER_END = "https://pablo.health/independence?src=panelguide-rates-end"
ASK = "mailto:rates@pablo.health?subject=Rates%20request"
ASK_CHECK = "mailto:rates@pablo.health?subject=Rate%20check"

CODES = ["90837", "90834", "90832", "90791", "90847"]
CODE_LABEL = {
    "90837": "90837 · 60 min",
    "90834": "90834 · 45 min",
    "90832": "90832 · 30 min",
    "90791": "90791 · intake",
    "90847": "90847 · family",
}
LICENSES = [
    "LCSW",
    "LPC",
    "LMFT",
    "Social worker (other)",
    "Addiction counselor",
    "Psych NP/CNS",
    "Psychologist",
    "Psychiatrist",
]
RUNG_OF = {
    "LCSW": "masters",
    "LPC": "masters",
    "LMFT": "masters",
    "Social worker (other)": "masters",
    "Addiction counselor": "masters",
    "Psych NP/CNS": "np",
    "Psychologist": "doctoral",
    "Psychiatrist": "doctoral",
}
LIC_LABEL = {
    "LPC": "LPC / LMHC",
    "master's": "Master's level (all)",
    "nurse practitioner": "Nurse practitioner (all)",
    "doctoral": "Doctoral (all)",
}
STATE = {"GA": "Georgia", "FL": "Florida", "FL-North": "Florida, north and central",
         "FL-South": "Florida, south and Tampa Bay", "CA-North": "Northern California",
         "CA-LA": "Los Angeles and the rest", "CA-SD": "San Diego", "CA": "All of California", "CA-Bay": "Bay Area"}
# Florida is shown by region: Aetna pays Florida independents on two regional standard sets
# (practice-location ZIP from the NPI registry). Statewide FL rows stay in the JSON, unshown.
# Georgia has no standard set (no rate covers most solo practices; Hachi, FINDINGS s21), so it
# gets no dashed line and no "paid exactly the standard rate" bar. Display order: FL north, FL south, GA.
REGIONS = ["FL-North", "FL-South", "GA"]
FL_REGIONS = ["FL-North", "FL-South"]
# California has its own section and its own files (data/aetna-2026-11/ca/), kept out of the
# FL/GA lists above so the FL/GA charts keep their scale. Its pull has no 90847.
CA = DATA / "ca"
CA_REGIONS = ["CA-North", "CA-LA", "CA-SD"]
TABLE_AREAS = REGIONS + CA_REGIONS
SET_LABEL = {"lower": "Lower set", "upper": "Upper set", "one": "One set"}


def load(name: str, folder: Path = DATA) -> list[dict]:
    return json.loads((folder / f"{name}.json").read_text())["rows"]


def keep(rows: list[dict]) -> list[dict]:
    """Drop any row resting on fewer than MIN_PRACTICES practices."""
    return [r for r in rows if r.get("practices") is None or r["practices"] >= MIN_PRACTICES]


def money(v: float | None) -> str:
    if v is None:
        return "—"
    s = f"${v:,.2f}"
    return s[:-3] if s.endswith(".00") else s


def pct(v: float | None) -> str:
    return "—" if v is None else f"{math.floor(v + 0.5)}%"  # half up, as people round


def lic(label: str) -> str:
    return LIC_LABEL.get(label, label)


def e(s: object) -> str:
    return escape(str(s))


SOURCE_FILES = [
    ("Aetna's public rate files page (no login)",
     "https://health1.aetna.com/app/public/#/one/insurerCode=AETNACVS_I&brandCode=ALICSI/machine-readable-transparency-in-coverage"),
    ('The exact file: Aetna Life Insurance Company in-network rates "pl-sk", Nov 5, 2026 '
     "(1.6 GB compressed, about 22 GB unpacked; JSON)",
     "https://mrf.healthsparq.com/aetnacvs-egress.nophi.kyruushsq.com/prd/mrf/AETNACVS_I/ALICSI/2026-11-05/"
     "inNetworkRates/2026-11-05_pl-sk-tr25_Aetna-Life-Insurance-Company.json.gz"),
    ("Aetna's index of all its files",
     "https://mrf.healthsparq.com/aetnacvs-egress.nophi.kyruushsq.com/prd/mrf/AETNACVS_I/ALICSI/latest_metadata.json"),
    ("The federal NPI registry download, for state and license (November 2026 file)",
     "https://download.cms.gov/nppes/NPI_Files.html"),
    ("The federal file format", "https://github.com/CMSgov/price-transparency-guide"),
    ("Medicare's 2026 Physician Fee Schedule, for the California comparison",
     "https://www.cms.gov/medicare/payment/fee-schedules/physician"),
]


def files_list() -> str:
    """The method card's source links, then this site's own aggregate JSON."""
    def link(label: str, href: str) -> str:
        return f'<a href="{e(href)}" target="_blank" rel="noopener">{e(label)}</a>'
    items = [f"          <li>{link(label, href)}</li>" for label, href in SOURCE_FILES]
    ours = ", ".join(link(f.name, f"../data/aetna-2026-11/{f.name}") for f in sorted(DATA.glob("*.json")))
    items.append(f"          <li>Our numbers behind this page: {ours}</li>")
    ca = ", ".join(link(f.name, f"../data/aetna-2026-11/ca/{f.name}") for f in sorted(CA.glob("*.json")))
    items.append(f"          <li>California: {ca}</li>")
    return "\n".join(items)


rates = keep(load("rates"))
standard = keep(load("standard"))
coverage = keep(load("coverage"))
ladder = {r["key"]: r for r in load("ladder")}
cohorts_all = load("cohorts")
cohorts = keep(cohorts_all)
platforms = load("platforms")

FLN = ladder["FL-North|90837"]
FLS = ladder["FL-South|90837"]
assert FLN["masters"] > FLS["masters"], "copy says north and central Florida's standard is the higher one"
STD = {st: ladder[f"{st}|90837"] for st in FL_REGIONS}


def row(rows: list[dict], key: str) -> dict:
    return next(r for r in rows if r["key"] == key)


# ---------------------------------------------------------------- charts


def domain(lo: float, hi: float, step: int = 10) -> tuple[float, float]:
    return (math.floor((lo - 5) / step) * step, math.ceil((hi + 5) / step) * step)


def ticks(d: tuple[float, float]) -> list[float]:
    span = d[1] - d[0]
    step = next(s for s in (10, 20, 25, 50, 100) if span / s <= 7)
    first = math.ceil(d[0] / step) * step
    return list(range(int(first), int(d[1]) + 1, step))


def x(v: float, d: tuple[float, float]) -> str:
    return f"{100 * (v - d[0]) / (d[1] - d[0]):.2f}%"


def axis(d: tuple[float, float], fmt=lambda t: f"${t}") -> str:
    marks = "".join(f'<span style="left:{x(t, d)}">{e(fmt(t))}</span>' for t in ticks(d))
    grid = "".join(f'<i style="left:{x(t, d)}"></i>' for t in ticks(d))
    return f'<div class="rrow axisrow"><div></div><div class="raxis">{marks}</div></div>', grid


def range_chart(label: str, groups: list[tuple[str, list[tuple[int, dict | None, str]], list[float]]],
                d: tuple[float, float]) -> str:
    """groups: (group label, [(series index, row, tooltip title)], reference values)."""
    ax, grid = axis(d)
    out = [f'<div class="rchart" role="img" aria-label="{e(label)}">']
    for glabel, series, ref in groups:
        lines = []
        for si, r, title in series:
            if r is None:
                lines.append('<div class="rs"></div>')
                continue
            tip = (f"{title}: median {money(r['median'])}; middle half {money(r['p25'])} to {money(r['p75'])}; "
                   f"{r['practices']:,} practices")
            b_l, b_r = x(r["p25"], d), f"{max(0.6, 100 * (r['p75'] - r['p25']) / (d[1] - d[0])):.2f}%"
            lines.append(
                f'<div class="rs c{si}" title="{e(tip)}">'
                f'<i class="bx" style="left:{b_l};width:{b_r}"></i>'
                f'<i class="dt" style="left:{x(r["median"], d)}"></i></div>'
            )
        refl = "".join(f'<i class="ref" style="left:{x(v, d)}"></i>' for v in sorted(set(ref)))
        out.append(f'<div class="rrow"><div class="rlab">{e(glabel)}</div>'
                   f'<div class="rtrack">{grid}{refl}{"".join(lines)}</div></div>')
    out.append(ax)
    out.append("</div>")
    return "\n".join(out)


def license_chart(st: str) -> str:
    """One area's solo 90837 rates by license, on a scale shared by all three areas."""
    rows = [r for r in rates if r["code"] == "90837" and r["practice"] == "solo" and r["license"] in LICENSES
            and r["state"] in REGIONS]
    refs = [STD[s][RUNG_OF[l]] for s in FL_REGIONS for l in LICENSES]
    d = domain(min([r["p25"] for r in rows] + refs), max([r["p75"] for r in rows] + refs))
    groups = []
    for l in LICENSES:
        r = next((q for q in rows if q["license"] == l and q["state"] == st), None)
        if r:
            groups.append((lic(l), [(0, r, f"{STATE[st]}, {lic(l)}, solo, 90837")],
                           [STD[st][RUNG_OF[l]]] if st in STD else []))
    return range_chart(f"{STATE[st]}: solo practice 90837 rates by license", groups, d)


def code_chart(st: str) -> str:
    allm = [r for r in rates if r["license"] == "master's"]
    refs = [ladder[f"{s}|{c}"]["masters"] for s in FL_REGIONS for c in CODES]
    d = domain(min([r["p25"] for r in allm] + refs), max([r["p75"] for r in allm] + refs))
    groups = []
    for c in CODES:
        series = []
        for si, p in enumerate(["solo", "group"]):
            r = next((q for q in allm if q["state"] == st and q["code"] == c and q["practice"] == p), None)
            series.append((si, r, f"{STATE[st]}, {CODE_LABEL[c]}, master's level, {p}"))
        groups.append((CODE_LABEL[c], series, [ladder[f"{st}|{c}"]["masters"]] if st in FL_REGIONS else []))
    return range_chart(f"{STATE[st]}: master's-level solo and group rate ranges for five therapy codes", groups, d)


def takeit_chart(st: str, rows: list[dict] | None = None) -> str:
    out = [f'<div class="stack" role="img" aria-label="{e(STATE[st])}: how often Aetna lists exactly its standard 90837 rate for solo practices, more, or less, by license level">']
    for g in ["master's", "nurse practitioner", "doctoral"]:
        r = next((q for q in rows or standard if q["license"] == g and q["state"] == st and q["code"] == "90837"), None)
        if r is None:
            continue
        on = 100 * r["on_standard"] / r["practices"]
        ab = 100 * r["above"] / r["practices"]
        be = 100 * r["below"] / r["practices"]
        tip = (f"{STATE[st]}, {lic(g)}, solo, 90837: standard rate {money(r['standard'])}; exactly it {r['on_standard']} "
               f"({pct(r['pct_on'])}); more {r['above']} ({pct(r['pct_above'])}); less {r['below']}; "
               f"{r['practices']:,} solo practices")
        segs = ""
        for val, cls in ((on, "on"), (ab, "ab"), (be, "be")):
            if val > 0:
                txt = pct(val) if val >= 9 else ""
                segs += f'<i class="{cls}" style="width:{val:.2f}%">{txt}</i>'
        out.append(f'<div class="srow" title="{e(tip)}"><div class="rlab">{e(lic(g).replace(" (all)", ""))}'
                   f'<small>{r["practices"]:,} practices</small></div><div class="sbar">{segs}</div></div>')
    out.append("</div>")
    return "\n".join(out)


def platforms_chart() -> str:
    rows = [r for r in platforms if r["masters"] is not None]
    vals = [r["masters"] for r in rows]
    d = (math.floor((min(vals) - 10) / 10) * 10, math.ceil((max(vals) + 10) / 10) * 10)
    ax, grid = axis(d)
    out = ['<div class="rchart" role="img" aria-label="What Aetna lists for each platform for a master\'s-level 90837 in Florida">']
    names = list(dict.fromkeys(r["platform"] for r in rows))
    for n in names:
        rs = [r for r in rows if r["platform"] == n]
        tip = f"{n}, master's level, 90837: " + "; ".join(f"{SET_LABEL[r['set']]} {money(r['masters'])}" for r in rs) \
            + f"; {rs[0]['clinicians']:,} Florida clinicians"
        link = ""
        if len(rs) > 1:
            lo, hi = min(r["masters"] for r in rs), max(r["masters"] for r in rs)
            link = f'<i class="pl" style="left:{x(lo, d)};width:{100 * (hi - lo) / (d[1] - d[0]):.2f}%"></i>'
        dots = "".join(f'<i class="pd {"c1" if r["set"] == "upper" else "c0"}" style="left:{x(r["masters"], d)}"></i>' for r in rs)
        out.append(f'<div class="rrow" title="{e(tip)}"><div class="rlab">{e(n)}</div>'
                   f'<div class="rtrack">{grid}'
                   f'<div class="rs prow">{link}{dots}</div></div></div>')
    out.append(ax)
    out.append("</div>")
    return "\n".join(out)


def cohort_chart(st: str) -> str:
    order = sorted({(r["cohort_order"], r["cohort"]) for r in cohorts_all})
    out = [f'<div class="cchart" role="img" aria-label="{e(STATE[st])}: share of master\'s-level solo practices whose listed 90837 rate is above the standard rate, by NPI year">']
    for _, c in order:
        r = next((q for q in cohorts if q["cohort"] == c and q["state"] == st and q["practice"] == "solo"), None)
        if r is None:
            bars = '<div class="cb"><span class="na">Too few practices to show</span></div>'
        else:
            tip = (f"{STATE[st]}, NPI {c}: {pct(r['pct_above'])} listed above the standard rate; exactly it {r['on_standard']}, "
                   f"less {r['below_standard']}; median {money(r['median'])}; {r['practices']:,} master's-level solo practices")
            bars = (f'<div class="cb" title="{e(tip)}"><i class="c0" style="width:{r["pct_above"]:.1f}%"></i>'
                    f'<span>{pct(r["pct_above"])} <small>({r["practices"]:,})</small></span></div>')
        out.append(f'<div class="crow"><div class="rlab">{e(c)}</div><div>{bars}</div></div>')
    out.append("</div>")
    return "\n".join(out)


# ---------------------------------------------------------------- tables


def table(head: list[str], body: Sequence[Sequence[str | tuple[str, str]]], left: int) -> str:
    """A cell is text, or (text, note) for a short note printed under the number."""
    def td(c: str | tuple[str, str]) -> str:
        return f"<td>{e(c)}</td>" if isinstance(c, str) else f'<td>{e(c[0])}<small class="cn">{e(c[1])}</small></td>'
    th = "".join(f"<th>{e(h)}</th>" for h in head)
    trs = "".join("<tr>" + "".join(td(c) for c in r) + "</tr>" for r in body)
    return f'<div class="tbl l{left}"><table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div>'


def takeit_table() -> str:
    order = ["master's", *LICENSES[:5], "nurse practitioner", "Psych NP/CNS", "doctoral", "Psychologist", "Psychiatrist"]
    rows = sorted((r for r in standard if r["code"] == "90837" and r["state"] in FL_REGIONS),
                  key=lambda r: (REGIONS.index(r["state"]), order.index(r["license"])))
    body = [[STATE[r["state"]], lic(r["license"]), money(r["standard"]), f"{r['practices']:,}", pct(r["pct_on"]),
             pct(r["pct_above"]), money(r["median_above"]), pct(100 * r["below"] / r["practices"])] for r in rows]
    return table(["Where", "License", "Standard rate", "Solo practices", "Exactly it", "More",
                  "Median if more", "Less"], body, 2)


def platforms_table() -> str:
    body = [[r["platform"], SET_LABEL[r["set"]], f"{r['clinicians']:,}", money(r["masters"]), money(r["np"]),
             money(r["doctoral"])] for r in platforms]
    return table(["Platform", "Rate set", "FL clinicians", "Master's level", "Nurse practitioner", "Doctoral"], body, 2)


def full_table() -> str:
    rows = [r for r in rates + ca_rates if r["license"] in LICENSES and r["state"] in TABLE_AREAS]
    rows.sort(key=lambda r: (TABLE_AREAS.index(r["state"]), LICENSES.index(r["license"]), CODES.index(r["code"]),
                             0 if r["practice"] == "solo" else 1))
    body = [[STATE[r["state"]], lic(r["license"]), CODE_LABEL[r["code"]], r["practice"], f"{r['practices']:,}",
             money(r["low"]), money(r["p25"]), money(r["median"]), money(r["p75"]), money(r["high"])] for r in rows]
    return table(["Where", "License", "Code", "Practice", "Practices", "Low", "Middle half from", "Median",
                  "Middle half to", "High"], body, 4)


# ---------------------------------------------------------------- page

fln_m = row(standard, "FL-North|master's|90837")
fls_m = row(standard, "FL-South|master's|90837")
ga_m = row(standard, "GA|master's|90837")
none_below = all(r["below"] == 0 for r in standard if r["state"] in FL_REGIONS)
cov_fl = row(coverage, "FL|solo|90837")["pct_mapped"]
cov_ga = row(coverage, "GA|solo|90837")["pct_mapped"]
hw_lo = row(platforms, "Headway|lower")["masters"]
hw_up = row(platforms, "Headway|upper")["masters"]

# Georgia: no standard rate. Its copy rests on these; the build stops if the data stops saying them.
ga_solo_m = row(rates, "GA|solo|master's|90837")
assert 100 * ga_m["on_standard"] / ga_m["practices"] < 10, "copy says no rate covers even one in ten GA solo practices"
assert ga_solo_m["low"] == 65 and ga_solo_m["low_n"] == ga_m["below"], "copy says the GA low rate is a $65 schedule"
assert 0.2 <= ga_m["below"] / ga_m["practices"] <= 0.3, "copy says the $65 schedule covers about a quarter"
assert 99 <= ga_solo_m["median"] <= 112 and ga_m["median_above"] <= 112, "copy says most of the rest list about $99 to $112"


def georgia_table() -> str:
    order = ["master's", *LICENSES, "nurse practitioner", "doctoral"]
    rs = sorted((r for r in rates if r["state"] == "GA" and r["practice"] == "solo" and r["code"] == "90837"
                 and r["license"] in order), key=lambda r: order.index(r["license"]))
    body = [[lic(r["license"]), f"{r['practices']:,}", money(r["low"]), money(r["median"]), money(r["high"])] for r in rs]
    return table(["License", "Solo practices", "Low", "Median", "High"], body, 1)


# ---------------------------------------------------------------- California

ca_rates = keep(load("rates", CA))
ca_standard = keep(load("standard", CA))
ca_coverage = keep(load("coverage", CA))
ca_ladder = {r["key"]: r for r in load("ladder", CA)}
ca_platforms = load("platforms", CA)
ca_regions = {r["key"]: r for r in load("regions", CA)}
ca_medicare = keep(load("medicare", CA))
_pmhnp = json.loads((CA / "pmhnp.json").read_text())
ca_np = {r["key"]: r for r in keep(_pmhnp["rows"])}
bay_bracket = {r["code"]: r for r in _pmhnp["bay_addon_bracket"] if r["group"] == "exactly the two listed rates"}
bay_solo = keep(_pmhnp["bay_solo_psych_np_9"])
_pp = json.loads((CA / "platforms_pmhnp.json").read_text())
CA_STD = {st: ca_ladder[f"{st}|90837"] for st in CA_REGIONS}
CA_TOP = ca_ladder["CA|90837"]
CA_AREAS = ["CA", *CA_REGIONS]  # statewide first, beside the regions
ca_cov = row(ca_coverage, "CA|solo|90837")

# The copy rests on these; the build stops if the data stops saying them.
assert min(CA_STD[s]["masters"] for s in CA_REGIONS) > FLN["masters"], "copy says California pays more than Florida"
assert all(round(r["masters"] / r["doctoral"], 2) == 0.75 and round(r["np"] / r["doctoral"], 2) == 0.85
           for r in CA_STD.values()), "copy says California uses the 75/85/100 ladder"
assert (CA_TOP["masters"], CA_TOP["np"]) == (CA_STD["CA-LA"]["masters"], CA_STD["CA-LA"]["np"]), \
    "copy says the statewide set is the Los Angeles set"
assert "90847" not in {r["code"] for r in ca_rates}, "California has no 90847: CODE_LABEL rows for it would be empty"


def zips(key: str) -> str:
    z = [p.replace("-", " and " if int(p[-3:]) - int(p[:3]) == 1 else " to ") for p in ca_regions[key]["zip3"]]
    return z[0] if len(z) == 1 else ", ".join(z[:-1]) + " and " + z[-1]


def share(r: dict, part: str) -> str:
    return pct(100 * r[part] / r["practices"])


def ca_ladder_table() -> str:
    std = {"CA": CA_TOP, **CA_STD}
    body = [[STATE[st], money(std[st]["masters"]), money(std[st]["np"]), money(std[st]["doctoral"]),
             f"{std[st]['practices_on_it']:,}"] for st in CA_AREAS]
    return table(["Where", "Master's level", "Nurse practitioner", "Doctoral", "Practices on it"], body, 1)


def ca_standard_table() -> str:
    order = ["master's", "nurse practitioner", "doctoral"]
    rows = sorted((r for r in ca_standard if r["code"] == "90837" and r["state"] in CA_AREAS and r["license"] in order),
                  key=lambda r: (CA_AREAS.index(r["state"]), order.index(r["license"])))
    body = [[STATE[r["state"]], lic(r["license"]).replace(" (all)", ""), money(r["standard"]), f"{r['practices']:,}",
             share(r, "on_standard"), share(r, "above"), share(r, "below")] for r in rows]
    return table(["Where", "License", "Standard rate", "Solo practices", "Exactly it", "More", "Less"], body, 2)


def ca_codes_table() -> str:
    def cell(st: str, c: str, k: str) -> str | tuple[str, str]:
        v = ca_ladder[f"{st}|{c}"][k]
        if v is not None:
            return money(v)
        top = ca_ladder[f"CA|{c}"]
        assert k == "np" and all(ca_ladder[f"{s}|{c}"]["np"] == top["np"] for s in ("CA-LA", "CA-SD")), \
            "note says the rest of California has one NP rate for this code"
        assert round(top["np"] / top["doctoral"], 2) == 0.85, "note says the NP rate is 85% of the top"
        return "not listed", (f"Aetna's file lists no NP rate here. Elsewhere in California the NP rate is "
                              f"85% of the top ({money(top['np'])}).")
    body = [[CODE_LABEL[c], STATE[st], *(cell(st, c, k) for k in ("masters", "np", "doctoral"))]
            for c in ["90834", "90832", "90791"] for st in CA_AREAS]
    return table(["Code", "Where", "Master's level", "Nurse practitioner", "Doctoral"], body, 2)


NP_CODES = [("90837", "90837 · 60 min"), ("99213", "99213 · office visit"), ("99214", "99214 · office visit"),
            ("99215", "99215 · office visit"), ("90792", "90792 · psychiatric evaluation"),
            ("90833", "90833 · add-on, 30 min"), ("90836", "90836 · add-on, 45 min"),
            ("99213+90833", "99213 + 90833"), ("99214+90833", "99214 + 90833"), ("99214+90836", "99214 + 90836")]
NP_AREAS = ["CA", *CA_REGIONS]


def np_elsewhere(code: str) -> str:
    """Where a region has no NP rate: the California-wide one, said as "elsewhere" only if LA and San Diego match it."""
    v = ca_np[f"CA|all|{code}"]["median"]
    where = "Elsewhere in" if all(ca_np[f"{s}|all|{code}"]["median"] == v for s in ("CA-LA", "CA-SD")) else "Across"
    what = "the NP rate is" if "+" not in code else "the pair is"
    return f"{where} California {what} {money(v)}."


def np_cell(area: str, code: str) -> str | tuple[str, str]:
    r = ca_np.get(f"{area}|all|{code}")
    if r:
        if area in FLAT_99214 and code == "99214":
            return money(r["median"]), f"Aetna also lists a flat office price: {money(FLAT_99214[area])}."
        return money(r["median"])
    assert area == "CA-North", "only Northern California has NP cells with no rate"
    addon = code.split("+")[-1]
    b = bay_bracket.get(code)
    if b:
        return (f"{money(b['pair_low_median'])} to {money(b['pair_high_median'])}†",
                f"Aetna's file lists no NP rate for {addon} here. {np_elsewhere(code)}")
    if code in ("90833", "90836"):
        b = bay_bracket["99214+" + code]
        return (f"{money(b['addon_low'])} or {money(b['addon_high'])}†",
                f"Aetna's file lists no NP rate here, only {money(b['addon_low'])} and {money(b['addon_high'])}. "
                f"{np_elsewhere(code)}")
    return "not listed", f"Aetna's file lists no NP rate for {addon} here. {np_elsewhere(code)}"


def np_label(code: str, label: str) -> str | tuple[str, str]:
    return (label, "Aetna also lists one flat office price; see below.") if code in ("99213", "99215") else label


def ca_np_table() -> str:
    body: list[list[str | tuple[str, str]]] = [[np_label(c, label), *(np_cell(a, c) for a in NP_AREAS)]
                                               for c, label in NP_CODES]
    body.append(["Practices (90837)", *(f"{ca_np[f'{a}|all|90837']['practices']:,}" for a in NP_AREAS)])
    return table(["Code", "California", "Northern California", "Los Angeles and the rest", "San Diego"], body, 1)


RUNGS = ["master's", "nurse practitioner", "doctoral"]
RUNG_KEY = {"master's": "masters", "nurse practitioner": "np", "doctoral": "doctoral"}
_bay = json.loads((CA / "bay.json").read_text())
bay_np = {r["code"]: r for r in keep(_bay["rows"])}
bay_masters = _bay["masters_solo_90837"]
assert bay_masters["median"] == CA_STD["CA-North"]["masters"], "copy says the Bay median is the Northern California rate"
assert bay_masters["state_standard"] == CA_TOP["masters"], "copy says 92% list more than the statewide rate"


def ca_license_chart() -> str:
    """Solo 90837 by license level: statewide, each region, and the Bay Area (master's level only)."""
    std = {"CA": CA_TOP, **CA_STD, "CA-Bay": CA_STD["CA-North"]}
    groups: list[tuple[str, list[tuple[int, dict | None, str]], list[float]]] = []
    for st in ["CA", "CA-North", "CA-Bay", "CA-LA", "CA-SD"]:
        series: list[tuple[int, dict | None, str]] = []
        for si, g in enumerate(RUNGS):
            if st == "CA-Bay":
                r = bay_masters if g == "master's" else None
            else:
                r = row(ca_rates, f"{st}|solo|{g}|90837")
            series.append((si, r, f"{STATE[st]}, {lic(g)}, solo, 90837"))
        refs = [std[st][RUNG_KEY[g]] for g, (_, r, _) in zip(RUNGS, series) if r]
        groups.append((STATE[st], series, refs))
    vals = [v for _, ss, refs in groups for v in refs + [x for _, r, _ in ss if r for x in (r["p25"], r["p75"])]]
    return range_chart("California: solo practice 90837 rates by license level, statewide and by region", groups,
                       domain(min(vals), max(vals)))


BAY_CODES = ["90837", "99214", "90792", "99213+90833", "99214+90836", "99214+90833"]
BAY_RANGE = "99214+90833"  # shown as the two listed add-on rates, not a median


def bay_chart() -> str:
    groups: list[tuple[str, list[tuple[int, dict | None, str]], list[float]]] = []
    for c in BAY_CODES:
        label = dict(NP_CODES)[c]
        bay = None if c == BAY_RANGE else bay_np[c]
        groups.append((label, [(0, bay, f"Bay Area, psych NP, {label}"),
                               (1, ca_np[f"CA|all|{c}"], f"All of California, psych NP, {label}")], []))
    vals = [x for _, ss, _ in groups for _, r, _ in ss if r for x in (r["p25"], r["p75"])]
    return range_chart("Bay Area and all of California: psych NP rate ranges by code", groups, domain(min(vals), max(vals)))


def bay_table() -> str:
    def cells(r: dict) -> list[str | tuple[str, str]]:
        return [f"{r['practices']:,}", money(r["low"]), money(r["p25"]), money(r["median"]), money(r["p75"]), money(r["high"])]
    body: list[list[str | tuple[str, str]]] = []
    for c in BAY_CODES:
        label = dict(NP_CODES)[c]
        r = bay_np[c]
        if c == BAY_RANGE:
            b = bay90833
            bay: list[str | tuple[str, str]] = [f"{b['practices']:,}", "—", "—",
                   (f"{money(b['pair_low_median'])} to {money(b['pair_high_median'])}",
                    f"The {r['practices']} practices that list a nurse practitioner rate for 90833 have a median of "
                    f"{money(r['median'])}."), "—", "—"]
        else:
            bay = cells(r)
            if "+" in c:
                bay[3] = (money(r["median"]), f"Only the {r['practices']} practices that list a nurse practitioner rate for "
                                  f"{c.split('+')[1]}.")
        body.append([label, STATE["CA-Bay"], *bay])
        body.append([label, STATE["CA"], *cells(ca_np[f"CA|all|{c}"])])
    return table(["Code", "Where", "Practices", "Low", "Middle half from", "Median", "Middle half to", "High"], body, 2)


np_floor = min(r["practices"] for r in ca_np.values() if r["practice"] == "all" and r["state"] in NP_AREAS)
bay90833 = bay_bracket["99214+90833"]
bay90836 = bay_bracket["99214+90836"]
bay_solo_90837 = next(r for r in bay_solo if r["code"] == "90837")
bay_solo_99214 = next(r for r in bay_solo if r["code"] == "99214")
bay_solo_90792 = next(r for r in bay_solo if r["code"] == "90792")
assert len({r["on_most_common"] for r in (bay_solo_90837, bay_solo_99214, bay_solo_90792)}) == 1, \
    "copy says each most common Bay solo rate is listed by the same number of practices"
assert ca_np["CA-Bay|all|99214"]["median"] == bay90833["em_99214_np_median"], "copy says the Bay range starts from the 99214 median"
# Flat office price for 99214 by region: in the relay README (open question 1), not in the JSON.
FLAT_99214 = {"CA-North": 111.58, "CA-LA": 94.50, "CA-SD": 85.28}
np99214 = {s: ca_np[f"{s}|all|99214"]["median"] for s in CA_REGIONS}
assert all(FLAT_99214[s] < np99214[s] for s in ("CA-LA", "CA-SD")), "copy says the flat price is lower in LA and San Diego"
assert abs(FLAT_99214["CA-North"] - np99214["CA-North"]) < 2, "copy says the two are about the same in Northern California"

MC_AREAS = [("05", "San Francisco, Oakland"), ("09", "San Jose"), ("18", "Los Angeles, Orange"), ("72", "San Diego")]
MC_CODES = ["90837", "99214", "90792", "99214+90833"]


def ca_medicare_table() -> str:
    by = {r["key"]: r for r in ca_medicare}
    def cell(k: str) -> str:
        r = by.get(k)
        return "—" if r is None else f"{pct(r['pct_median'])} of {money(r['medicare_np85'])}"
    body = [[dict(NP_CODES)[c].split(" · ")[0], *(cell(f"{a}|{c}") for a, _ in MC_AREAS)] for c in MC_CODES]
    return table(["Code", *(n for _, n in MC_AREAS)], body, 1)


mc_shown = [r for r in ca_medicare if r["code"] in MC_CODES]


def ca_platforms_table() -> str:
    body = [[r["platform"], SET_LABEL[r["set"]], f"{r['clinicians']:,}", money(r["masters"]), money(r["np"]),
             money(r["doctoral"])] for r in ca_platforms]
    return table(["Platform", "Rate set", "CA clinicians", "Master's level", "Nurse practitioner", "Doctoral"], body, 2)


def ca_np_platforms_table() -> str:
    names = list(dict.fromkeys(r["platform"] for r in _pp["rows"]))
    def rate(n: str, code: str) -> str:
        r = next(q for q in _pp["rows"] if q["platform"] == n and q["code"] == code)
        return " or ".join(money(v) for v in r["np_rung_by_set"]) or "—"
    def pair(n: str) -> str:
        return " or ".join(money(q["np_rate"]) for q in _pp["pairs"] if q["platform"] == n) or "—"
    body = [[n, f"{next(q for q in _pp['rows'] if q['platform'] == n)['psych_np_clinicians']:,}",
             rate(n, "90837"), rate(n, "99214"), rate(n, "90833"), pair(n)] for n in names]
    return table(["Platform", "CA psych NPs", "90837", "99214", "90833", "99214 + 90833"], body, 1)


def ca_section() -> str:
    n, la, sd = (CA_STD[s] for s in CA_REGIONS)
    sn, sla, ssd = (row(ca_standard, f"{s}|master's|90837") for s in CA_REGIONS)
    s_all = row(ca_standard, "CA|master's|90837")
    nl = ca_ladder["CA-North|90834"], ca_ladder["CA-North|90791"]
    bay_over_la = round((n["masters"] / la["masters"] - 1) * 100)
    return f"""<section id="california">
      <h2>California: the same ladder, three regions</h2>
      <p>California uses the same license ladder as Florida, in three regions, at a higher dollar level. For a 60-minute session (90837) the master's-level rate is <b>{money(n["masters"])}</b> in Northern California, <b>{money(la["masters"])}</b> in Los Angeles and the rest, and <b>{money(sd["masters"])}</b> in San Diego.</p>
      {ca_ladder_table()}
      <p class="sub">The standard rates for 90837, the ones most practices in each region are on.</p>
      <p class="region"><b>Which California region are you in?</b> It goes by where you practice. Northern California, including the Bay Area, is ZIP codes starting {zips("CA-North")}. San Diego is {zips("CA-SD")}. Los Angeles and the rest is {zips("CA-LA")}: the rest of southern California and the Central Coast. Fresno and the Central Valley, Stockton and Modesto, and Sacramento and the north ({zips("CA-unplaced")}) are in no region, because their rates are mixed; they count only in the California-wide numbers. A group counts in the region where most of its clinicians practice. Aetna does not list a higher rate for San Francisco, Palo Alto or Beverly Hills than for elsewhere in their region: the Northern California rate is {bay_over_la}% above Los Angeles and the rest ({money(n["masters"])} against {money(la["masters"])} for master's-level 90837).</p>
      <p>{share(ca_cov, "mapped")} of California solo practices ({ca_cov["mapped"]:,} of {ca_cov["practices"]:,}) list their 90837 rates on the ladder. Within its own region, Aetna lists exactly the standard rate for {share(sn, "on_standard")} of master's-level solo practices in Northern California, {share(sla, "on_standard")} in Los Angeles and the rest, and {share(ssd, "on_standard")} in San Diego. Across the whole state it is {share(s_all, "on_standard")}, because the regions differ.</p>
      <div class="card">
        <div class="legend"><span><i class="kon"></i>Exactly the standard rate</span><span><i class="kab"></i>More</span><span><i class="kbe"></i>Less</span></div>
        <h3>All of California · most common {money(CA_TOP["masters"])} master's level</h3>
        {takeit_chart("CA", ca_standard)}
        <h3>Northern California · standard {money(n["masters"])} master's level</h3>
        {takeit_chart("CA-North", ca_standard)}
        <h3>Los Angeles and the rest · standard {money(la["masters"])} master's level</h3>
        {takeit_chart("CA-LA", ca_standard)}
        <h3>San Diego · standard {money(sd["masters"])} master's level</h3>
        {takeit_chart("CA-SD", ca_standard)}
      </div>
      {ca_standard_table()}
      <p class="sub">Solo practices, 90837. Nurse practitioners in solo practice are few, so those rows rest on fewer practices. All of California is measured against the most common set, which is the Los Angeles set.</p>
      <p>The chart puts the three license levels side by side: all of California, each region, and the Bay Area. In the Bay Area the master's-level median is {money(bay_masters["median"])}, the Northern California rate, and {pct(bay_masters["pct_above"])} of its {bay_masters["practices"]:,} master's-level solo practices list more than the most common California rate of {money(bay_masters["state_standard"])}.</p>
      <div class="card">
        <div class="legend"><span><i class="k0"></i>Master's level</span><span><i class="k1"></i>Nurse practitioner</span><span><i class="k2"></i>Doctoral</span><span><i class="kb"></i>Middle half</span><span><i class="kr"></i>Standard rate</span></div>
        {ca_license_chart()}
      </div>
      <p class="sub">Solo practices, 90837. The dot is the median; the bar is the middle half. Dashed lines: the area's standard rates (for the Bay Area, Northern California's). For the Bay Area this page has the master's-level row only.</p>
      <h3>The other therapy codes</h3>
      {ca_codes_table()}
      <p class="sub">In Northern California, {nl[0]["practices_on_it"]:,} of {nl[0]["solo_practices"]:,} solo practices list 90834 at the master's-level and doctoral rates only, and {nl[1]["practices_on_it"]:,} of {nl[1]["solo_practices"]:,} do the same for 90791. See the open questions in <a href="#method">the method</a>.</p>

      <h3 id="pmhnp">Psych NPs (PMHNP)</h3>
      <p>Psychiatric nurse practitioners are on the same ladder, at the middle rate: 85% of the top. This is Aetna's nurse practitioner rate for the codes a psych NP bills most, the median across solo practices and groups with a psych NP, by where their psych NPs practice. Each number rests on {np_floor} practices or more (the Bay Area ranges, {bay90833["practices"]}).</p>
      {ca_np_table()}
      <p class="sub">† Bay Area (ZIP codes starting {ca_regions["CA-North"]["bay_area_zip3"].replace("-", " to ")}). Aetna lists the add-on 90833 at {money(bay90833["addon_low"])} and {money(bay90833["addon_high"])} and no nurse practitioner rate, so 99214 + 90833 is {money(bay90833["pair_low_median"])} to {money(bay90833["pair_high_median"])}: the 99214 rate of {money(bay90833["em_99214_np_median"])} plus one of the two. 90836 is the same, at {money(bay90836["addon_low"])} or {money(bay90836["addon_high"])}. {bay90833["practices"]} Bay Area psych NP practices list exactly those add-on rates.</p>
      <p class="sub">Negotiated rates Aetna lists, not what anyone collected.</p>
      <p>Aetna also lists one flat office price for 99213, 99214 and 99215, on the same clinicians, and the file does not say which applies. In Los Angeles and the rest ({money(FLAT_99214["CA-LA"])} against the {money(np99214["CA-LA"])} nurse practitioner rate for 99214) and in San Diego ({money(FLAT_99214["CA-SD"])} against {money(np99214["CA-SD"])}) the flat price is lower, so read the office-visit numbers there as the high end. In Northern California the two are about the same ({money(FLAT_99214["CA-North"])} against {money(np99214["CA-North"])}). The therapy codes have no flat price.</p>
      <h3 id="bay-area">Psych NPs in the Bay Area</h3>
      <p>Bay Area psych NP practices (ZIP codes starting {ca_regions["CA-North"]["bay_area_zip3"].replace("-", " to ")}), solo practices and groups together, beside all of California. For 90837 the Bay Area median is {money(bay_np["90837"]["median"])} on {bay_np["90837"]["practices"]} practices, against {money(ca_np["CA|all|90837"]["median"])} statewide.</p>
      <div class="card">
        <div class="legend"><span><i class="k0"></i>Bay Area</span><span><i class="k1"></i>All of California</span><span><i class="kb"></i>Middle half</span></div>
        {bay_chart()}
      </div>
      <p class="sub">The dot is the median; the bar is the middle half. 99214 + 90833 has no Bay Area bar: as in the table above (†), the Bay Area pair is a range, shown in the table below.</p>
      {bay_table()}
      <p class="sub">In the Bay Area, {bay_np["90833"]["practices"]} practices list a nurse practitioner rate for 90833 (median {money(bay_np["90833"]["median"])}) and {bay90833["practices"]} list only {money(bay90833["addon_low"])} and {money(bay90833["addon_high"])} (†). The pairs rest only on the practices that list a nurse practitioner rate for the add-on. Negotiated rates Aetna lists, not what anyone collected.</p>
      <p>Solo psych NPs in the Bay Area are few: {bay_solo_90837["practices"]} practices list a nurse practitioner rate for 90837, the fewest this page shows. The most common rates, each listed by {bay_solo_90837["on_most_common"]} of the {bay_solo_90837["practices"]}: {money(bay_solo_90837["most_common"])} for 90837, {money(bay_solo_99214["most_common"])} for 99214 and {money(bay_solo_90792["most_common"])} for 90792.</p>
      <p>Compared with Medicare: Aetna's nurse practitioner rate as a share of Medicare's 2026 rate for nurse practitioners in the same Medicare area, for the middle practice.</p>
      {ca_medicare_table()}
      <p class="sub">Medicare pays nurse practitioners 85% of its physician rate; these use its office (non-facility) rate. Each share rests on {min(r["practices"] for r in mc_shown)} to {max(r["practices"] for r in mc_shown)} practices. Bay Area pairs are a range, so they have no share.</p>

      <h3>What Aetna lists for the platforms: California</h3>
      <p>This is what Aetna lists for the platform, not what the platform pays a clinician. The rates are the same everywhere in California.</p>
      {ca_platforms_table()}
      {ca_np_platforms_table()}
      <p class="sub">Psych NPs: the nurse practitioner rate; "or" means two sets are listed and the file doesn't say which applies. Headway's and Alma's 99214 + 90833 use the lower set. Rula lists two tax IDs with different sets. Grow is matched by the name on its tax ID, so it is likely, not certain.</p>
    </section>"""


CA_METHOD = """<h3>California</h3>
        <ul>
          <li>Same file and registry as above. Regions go by practice ZIP code, as in Florida; the ZIP codes are in <a href="#california">California</a>. The California numbers cover the individual therapy and psychiatry codes; family sessions (90847) were not in this pull.</li>
          <li>Psych NPs: clinicians whose registry license is psychiatric or mental health nurse practitioner or clinical nurse specialist. Where a code lists three rates, the nurse practitioner rate is the one at 85% of the top. A pair adds the two codes' rates from the same practice.</li>
          <li>Medicare: the CMS 2026 Physician Fee Schedule, nurse practitioner rate (85% of the physician rate), office setting, by Medicare area.</li>
          <li>Platforms: each platform's largest California tax ID or IDs. Headway has other California tax IDs that we did not read.</li>
        </ul>
        <h3 id="open-questions">Two open questions, California</h3>
        <ul>
          <li><b>A flat office price beside the ladder.</b> For 99213, 99214 and 99215, most contracts list the three-rate ladder and also one flat price on a separate list for office visits, on the same clinicians. The file does not say which one governs an office visit. The office-visit numbers on this page are the ladder rate; how the flat price compares is in <a href="#pmhnp">Psych NPs</a>.</li>
          <li><b>No nurse practitioner rate on some Northern California lists.</b> In the Bay Area the add-ons 90833 and 90836 list two rates and no nurse practitioner rate, and most Northern California solo practices list 90834 and 90791 the same way. In Los Angeles and San Diego most lists have the middle rate. The file does not say why, or which listed rate a nurse practitioner gets.</li>
        </ul>
        <p>If you know the answer to either, email <a href="mailto:rates@pablo.health">rates@pablo.health</a>.</p>"""

TITLE = "What Aetna pays therapists, by license and billing code"
DESC = ("Aetna's published in-network rates for therapy codes in Georgia, Florida and California: the rate for each license, "
        "how often a solo practice's listed rate is exactly the standard rate, and what Aetna lists for the platforms.")

page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(TITLE)} · The Panel Guide</title>
<link rel="canonical" href="https://thepanelguide.org/aetna-rates/">
<meta name="description" content="{e(DESC)}">
<meta property="og:type" content="article">
<meta property="og:url" content="https://thepanelguide.org/aetna-rates/">
<meta property="og:site_name" content="The Panel Guide">
<meta property="og:title" content="{e(TITLE)}">
<meta property="og:description" content="{e(DESC)}">
<meta property="og:image" content="https://thepanelguide.org/aetna-rates/hachi-grilled.jpg">
<meta name="twitter:card" content="summary_large_image">
<!-- Generated by tools/build_aetna_rates.py from data/aetna-2026-11/. Edit those, not this file. -->
<style>
  :root{{
    --paper:#f5efe3; --paper-2:#ece4d3; --ink:#1f2a24; --ink-2:#4a5650;
    --green:#2f5d48; --green-soft:#dfe8df; --rust:#a4532c; --rule:#d6cbb5; --amber:#c98b2b;
    --serif: "Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;
    --sans: -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
    --c0:var(--green); --c1:var(--rust); --c2:#3b6787;
  }}
  html,body{{background:var(--paper);margin:0}}
  .site{{background:var(--paper);color:var(--ink);font-family:var(--serif);line-height:1.55;font-size:17px}}
  .wrap{{max-width:820px;margin:0 auto;padding:0 28px}}
  header.top{{border-bottom:1px solid var(--rule)}}
  header.top .wrap{{display:flex;justify-content:space-between;align-items:center;padding-top:16px;padding-bottom:14px;flex-wrap:wrap;gap:8px}}
  .mark{{font-weight:700;letter-spacing:.01em;font-size:18px;color:inherit;text-decoration:none}}
  .mark span{{color:var(--rust)}}
  nav a{{font:14px var(--sans);color:var(--ink-2);text-decoration:none;margin-left:16px}}
  nav a:hover{{color:var(--green)}}
  .hero{{padding:48px 0 32px}}
  .dateline{{font:600 13px var(--sans);letter-spacing:.06em;color:var(--rust);margin:0 0 12px}}
  .kicker{{font:600 12px var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--rust)}}
  h1{{font-size:44px;line-height:1.08;margin:12px 0 10px;font-weight:600;letter-spacing:-.01em}}
  .byline{{font:14px/1.5 var(--sans);color:var(--ink-2);margin:0 0 18px}}
  .byline a{{color:inherit}}
  .lede{{font-size:21px;line-height:1.4;margin:0 0 16px;max-width:34em}}
  .facts{{font:14.5px/1.5 var(--sans);color:var(--ink-2);margin:0;padding:0;list-style:none}}
  .facts li{{padding-left:16px;position:relative;margin:2px 0}}
  .facts li:before{{content:"";position:absolute;left:2px;top:.6em;width:6px;height:6px;border-radius:50%;background:var(--green)}}
  section{{padding:40px 0;border-top:1px solid var(--rule)}}
  h2{{font-size:28px;line-height:1.15;margin:4px 0 14px;font-weight:600}}
  h3{{font:600 15px var(--sans);margin:18px 0 8px;letter-spacing:.02em}}
  p{{margin:0 0 14px;max-width:40em}}
  .sub{{font:14px/1.5 var(--sans);color:var(--ink-2)}}
  .ask{{background:var(--green-soft);border-left:3px solid var(--green);border-radius:0 10px 10px 0;padding:16px 20px;margin:26px 0 0;font:16px/1.5 var(--sans)}}
  .ask b{{font:600 19px var(--serif);display:block;margin-bottom:4px}}
  .ask a{{color:var(--green);font-weight:600}}
  .ask .ask-2{{display:block;margin-top:8px}}
  .callout{{background:var(--paper-2);border-radius:12px;padding:22px 24px 8px}}
  .callout h2{{font-size:24px;margin-top:0}}
  ol.steps{{padding:0;margin:8px 0 14px;list-style:none;font:15.5px/1.5 var(--sans);counter-reset:s}}
  ol.steps li{{counter-increment:s;padding:7px 0 7px 40px;position:relative}}
  ol.steps li:before{{content:counter(s);position:absolute;left:0;top:6px;width:26px;height:26px;border-radius:50%;
    background:var(--ink);color:var(--paper);font:600 13px/26px var(--sans);text-align:center}}
  .ladder{{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:8px 0 16px}}
  .ladder div{{background:var(--paper-2);border-radius:10px;padding:14px 16px;font:14px/1.4 var(--sans);color:var(--ink-2)}}
  .ladder b{{display:block;font:600 34px/1.1 var(--serif);color:var(--ink);margin:4px 0}}
  .ladder-h{{font:600 14px var(--sans);margin:14px 0 0;color:var(--ink)}}
  .region{{background:var(--paper-2);border-radius:10px;padding:12px 16px;font:14.5px/1.5 var(--sans);color:var(--ink-2)}}
  .region b{{color:var(--ink)}}
  .card{{background:#fbf8f1;border:1px solid var(--rule);border-radius:12px;padding:16px 18px 10px;margin:10px 0 14px}}
  .legend{{display:flex;flex-wrap:wrap;gap:6px 16px;font:13px var(--sans);color:var(--ink-2);margin:4px 0 8px}}
  .legend i{{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:-1px}}
  .legend .k0{{background:var(--c0)}} .legend .k1{{background:var(--c1)}} .legend .k2{{background:var(--c2)}}
  .legend .kon{{background:var(--green);border-radius:2px}} .legend .kab{{background:var(--amber);border-radius:2px}} .legend .kbe{{background:var(--ink-2);border-radius:2px}}
  .legend .kr{{width:16px;height:0;border-top:2px dashed var(--ink);border-radius:0;vertical-align:3px}}
  .legend .kb{{width:22px;height:8px;border-radius:4px;background:var(--ink-2);opacity:.35}}
  /* range charts */
  .rchart{{font:13px var(--sans)}}
  .rrow{{display:grid;grid-template-columns:10.5em 1fr;gap:10px;align-items:center;padding:5px 0}}
  .rlab{{color:var(--ink);line-height:1.25}}
  .rlab small{{display:block;color:var(--ink-2);font-size:11.5px}}
  .rtrack{{position:relative;padding:3px 0}}
  .rtrack > i{{position:absolute;top:0;bottom:0;width:0;border-left:1px solid #e6dcc8}}
  .rtrack > i.ref{{border-left:2px dashed var(--ink);z-index:1}}
  .rs{{position:relative;height:18px}}
  .rs i{{position:absolute;top:50%}}
  .rs .bx{{height:10px;margin-top:-5px;border-radius:5px;background:var(--c);opacity:.35}}
  .rs .dt{{width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--c);border:2px solid #fbf8f1;box-sizing:border-box;z-index:2}}
  .rs.c0{{--c:var(--c0)}} .rs.c1{{--c:var(--c1)}} .rs.c2{{--c:var(--c2)}}
  .prow{{height:22px}}
  .prow .pl{{height:2px;margin-top:-1px;background:var(--ink-2);opacity:.45}}
  .prow .pd{{width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:2px solid #fbf8f1;box-sizing:border-box;z-index:2}}
  .prow .pd.c0{{background:var(--c0)}} .prow .pd.c1{{background:var(--c1)}}
  .axisrow{{padding-top:0}}
  .raxis{{position:relative;height:18px;border-top:1px solid var(--ink-2);color:var(--ink-2);font-size:12px}}
  .raxis span{{position:absolute;top:3px;transform:translateX(-50%)}}
  /* stacked bars */
  .stack{{font:13px var(--sans)}}
  .srow{{display:grid;grid-template-columns:10.5em 1fr;gap:10px;align-items:center;padding:5px 0}}
  .sbar{{display:flex;height:22px;border-radius:4px;overflow:hidden;background:#e6dcc8}}
  .sbar i{{display:block;height:100%;color:#fff;font:600 12px/22px var(--sans);font-style:normal;text-align:center;overflow:hidden;white-space:nowrap}}
  .sbar .on{{background:var(--green)}} .sbar .ab{{background:var(--amber);color:var(--ink)}} .sbar .be{{background:var(--ink-2)}}
  /* cohort bars */
  .cchart{{font:13px var(--sans)}}
  .crow{{display:grid;grid-template-columns:6em 1fr;gap:10px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--rule)}}
  .cb{{position:relative;height:20px;margin:3px 0;background:#ece4d3;border-radius:3px}}
  .cb i{{position:absolute;left:0;top:0;bottom:0;border-radius:3px}}
  .cb i.c0{{background:var(--c0)}} .cb i.c1{{background:var(--c1)}} .cb i.c2{{background:var(--c2)}}
  .cb span{{position:absolute;left:8px;top:0;line-height:20px;color:#fff;font-weight:600;text-shadow:0 0 2px rgba(0,0,0,.35)}}
  .cb span small{{font-weight:400}}
  .cb span.na{{color:var(--ink-2);font-weight:400;text-shadow:none}}
  /* tables */
  .tbl{{overflow-x:auto;margin:8px 0 6px;-webkit-overflow-scrolling:touch}}
  table{{border-collapse:collapse;font:13.5px/1.35 var(--sans);font-variant-numeric:tabular-nums;width:100%;min-width:560px}}
  th{{text-align:right;font:600 11.5px var(--sans);letter-spacing:.05em;text-transform:uppercase;color:var(--ink-2);border-bottom:2px solid var(--ink);padding:7px 8px 5px}}
  td{{text-align:right;border-bottom:1px solid var(--rule);padding:6px 8px;white-space:nowrap}}
  .l1 th:first-child,.l1 td:first-child,.l2 th:nth-child(-n+2),.l2 td:nth-child(-n+2),.l4 th:nth-child(-n+4),.l4 td:nth-child(-n+4){{text-align:left}}
  .l1 table{{min-width:0}}
  td small.cn{{display:block;max-width:15em;margin-left:auto;font-size:11.5px;line-height:1.35;color:var(--ink-2);white-space:normal}}
  .l1 td:first-child small.cn,.l2 td:nth-child(-n+2) small.cn{{margin-left:0}}
  .tall{{max-height:520px;overflow:auto;border-bottom:1px solid var(--rule)}}
  .tall thead th{{position:sticky;top:0;background:var(--paper)}}
  /* story */
  figure{{margin:18px 0 0}}
  figure img{{width:100%;height:auto;border-radius:10px;border:1px solid var(--rule);display:block}}
  figcaption{{font:14px/1.5 var(--sans);color:var(--ink-2);margin-top:8px}}
  figure.top{{margin:0 0 18px}}
  details.method{{font:14.5px/1.55 var(--sans);color:var(--ink-2);background:#fbf8f1;border:1px solid var(--rule);border-radius:12px;padding:14px 18px;margin:0 0 22px}}
  details.method summary{{cursor:pointer;font:600 18px var(--serif);color:var(--ink)}}
  details.method h3{{color:var(--ink);margin-top:20px}}
  details.method p{{max-width:none}}
  details.method p:first-of-type{{margin-top:12px}}
  details.method ul{{padding-left:1.2em;display:grid;gap:8px;margin:12px 0 4px}}
  .closing{{font:15px/1.55 var(--sans);color:var(--ink-2)}}
  .closing a{{color:var(--green)}}
  footer{{background:var(--ink);color:#cfc7b6;font:13.5px/1.55 var(--sans);padding:28px 0 32px;margin-top:20px}}
  footer a{{color:#f2c9a8}}
  footer .wrap{{display:grid;gap:10px}}
  @media (max-width:640px){{
    .site{{font-size:16px}}
    .wrap{{padding:0 18px}}
    h1{{font-size:32px}}
    .lede{{font-size:19px}}
    nav a{{margin-left:12px}}
    .ladder{{grid-template-columns:1fr}}
    .ladder b{{font-size:28px}}
    .card{{padding:12px 12px 8px}}
    .rrow,.srow{{grid-template-columns:1fr;gap:2px}}
    .axisrow > div:first-child{{display:none}}
    .crow{{grid-template-columns:4.6em 1fr}}
  }}
</style>
</head>
<body>
<div class="site">

  <header class="top"><div class="wrap">
    <a class="mark" href="/">The Panel Guide<span>.</span></a>
    <nav><a href="/">The guide</a><a href="{e(OFFER)}">Pablo</a></nav>
  </div></header>

  <div class="wrap">
    <div class="hero">
      <h1>{e(TITLE)}</h1>
      <p class="dateline">Georgia, Florida and California · Aetna's published rate file, Nov 5, 2026</p>
      <p class="byline">By Kurt Niemi, who builds <a href="{e(OFFER)}">Pablo</a>.</p>
      <figure class="top">
        <img src="hachi-grilled.jpg" width="1200" height="800" alt="Illustration: a small shiba plushie, Hachi, sits at a table in an interrogation room while a man points at spreadsheets of insurance rates. Caption: Kurt grilled his AI assistant, until the numbers made sense.">
        <figcaption>Hachi is the AI assistant that ran the numbers. It took a few rounds.</figcaption>
      </figure>
      <p class="byline">This is my reading of the rates Aetna publishes. It is general information, not legal, tax or billing advice.</p>
      <details class="method" id="method">
        <summary>How we figured this out, and the full method</summary>
        <p>Aetna publishes every rate it has agreed to in a huge public file. The first look made no sense: almost every practice had three different rates listed for the same session code, and the file gave no hint which one applied. An easy explanation was "plan tiers" or "office versus telehealth", and we nearly stopped there.</p>
        <p>Kurt Niemi, who builds Pablo, kept pushing. Office versus non-office only gives two rates, not three, and the file showed the three prices were identical in every other way. So we looked at the numbers themselves. In every practice and every code, the three rates sat at exactly 75%, 85% and 100% of each other, to the cent.</p>
        <p>That split is familiar: Medicare pays clinical social workers, marriage and family therapists and counselors 75% of the physician rate, and nurse practitioners 85%. Then we found contracts in the same Aetna file that do put the license code next to the rate (AJ/HO for social workers and master's-level clinicians, TD for nurse level, AF/AH for physicians and psychologists). Those labelled rates sit at the same 75%, 85% and 100%. Aetna's own provider newsletter calls 85% its "standard policy" for nurse practitioners, and an independent analysis of Aetna's data describes the same ladder.</p>
        <p>So the three rates are a license ladder: master's level at 75% of the top rate, nurse practitioners at 85%, doctoral at 100%. Every practice's contract lists all three, and the one that applies depends on your license. Once we read it that way, the numbers lined up, and they are what this page shows.</p>
        <h3>The full method, and what it can't tell you</h3>
        <ul>
          <li>Source: Aetna Life Insurance Company's in-network rate file "pl-sk" (2026-11-05), used by 457 employer plans and covering Open Access Managed Choice and Choice POS II. Other Aetna files were not checked yet.</li>
          <li>State and license come from the federal NPI registry (November 2026): practice-location state and primary taxonomy. Florida LMHCs are counted with LPCs.</li>
          <li>Region: practice-location ZIP from the NPI registry; a group counts in the region where most of its clinicians practice.</li>
          <li>The license rates: most practices list three rates per code at 75%, 85% and 100% of the top one, without saying which is which. A few contracts in the same file label their rates with Aetna's license modifiers (AJ/HO master's level, TD nurse, AF/AH physician or psychologist), and those sit at exactly the same 75/85/100. Each clinician here gets the rate for their own license. Outside support: Aetna's own March 2022 provider update calls 85% of the physician rate its "standard policy for mid-level practitioners" (nurse practitioners, physician assistants, nurse midwives, clinical nurse specialists), and Serif Health's September 2026 analysis of Aetna's data describes the same "standard rate ladder": nurse practitioners at 85% and master's level at 75% of the PhD rate. No public Aetna document found states the 75% for master's level in its own words.</li>
          <li>Florida solo practices whose rates follow the 75/85/100 pattern: {pct(cov_fl)}; Georgia: {pct(cov_ga)}. The rest (mostly older round-dollar schedules in Georgia) don't say which rate is which license and are left out.</li>
          <li>Standard rate: the most common rate for that license and code in the state (in Florida, in the region). "Exactly the standard rate" means that rate is listed, to the cent.</li>
          <li>Low and high: the lowest and highest rate at least 11 practices list in Florida and Georgia, and 9 in California (or the 10% and 90% marks if those are further out), so no single practice's rate is shown.</li>
          <li>A few contracts (about 1%) also split each rate into office and non-office (facility, telehealth) prices. Only office or all-places prices are used here.</li>
          <li>Solo means a tax ID with exactly one clinician anywhere in the file. Everything else is a group. Platforms: the rates are what Aetna lists for the platform's tax ID (Florida, 90837, read with the same 75/85/100 pattern). What a platform passes on to its clinicians is not in the file.</li>
          <li>Rates under $20 were dropped as placeholders. Some listed contracts are dormant: a clinician can be in the file and rarely bill Aetna.</li>
          <li>Medians and ranges only. No individual clinician's rate is shown, and we leave out any row based on fewer than {MIN_PRACTICES} practices, so no number can point to one clinician.</li>
        </ul>
        {CA_METHOD}
        <h3>The files we used</h3>
        <ul class="files">
{files_list()}
        </ul>
        <p>Aetna publishes new files every month, so this link may stop working once the file is replaced.</p>
      </details>
      <p class="lede">Aetna's rates go by license, and in Florida by region. For a 60-minute session (90837) its standard rate for master's-level clinicians is <b>{money(FLN["masters"])}</b> in north and central Florida and <b>{money(FLS["masters"])}</b> in south Florida and Tampa Bay. Nurse practitioners: {money(FLN["np"])} and {money(FLS["np"])}. Psychologists and psychiatrists: {money(FLN["doctoral"])} and {money(FLS["doctoral"])}. Georgia has no single standard rate: see <a href="#georgia">Georgia</a>. California's rates are higher, on three regional sets: see <a href="#california">California</a>, which also covers psych NPs.</p>
      <p class="sub">Negotiated rates Aetna lists, not what anyone collected.</p>
      <div class="ask"><b>Want this for your state, your license or another insurer?</b>Email <a href="{ASK}">rates@pablo.health</a> and we'll run it.<span class="ask-2">Want to know if your contract is low? Email <a href="{ASK_CHECK}">rates@pablo.health</a> for a free rate check.</span></div>
    </div>

    <section id="start-here" class="callout">
      <h2>Start here: what does Aetna list for someone like you?</h2>
      <ol class="steps">
        <li><b>Find your license</b> in <a href="#by-license">What Aetna lists for each license</a> (LCSW, LPC / LMHC, LMFT, nurse practitioner, psychologist, psychiatrist).</li>
        <li><b>Look at the dashed line first.</b> That is Aetna's standard rate for your license: the rate a practice on the standard contract has, and what a new contract usually starts at. Florida has two, one for each region (see <a href="#region">which Florida region you are in</a>), and <a href="#california">California</a> three. Georgia has none, so its charts have no dashed line.</li>
        <li><b>Then look at the dot and the bar.</b> The dot is the median. The median is the rate in the middle when practices are lined up from lowest to highest. Many practices list exactly the same rate, so the median is often the standard rate itself. The bar shows where most practices' rates fall (the middle half). In Florida most solo practices list exactly their region's standard rate, so there the bar is often a thin mark on the dashed line. If the bar reaches well past the dashed line, many practices like yours list more than the standard rate.</li>
        <li><b>In Florida, check <a href="#standard-rate">How often Aetna lists exactly its standard rate</a></b> for how many solo practices list exactly that, and what the rest list.</li>
        <li><b>Use <a href="#table">the big table</a></b> at the bottom for other codes (45-minute sessions, intakes, family sessions).</li>
      </ol>
      <p class="sub">These are the rates Aetna has agreed to for its main national network, published because federal law requires it. They show the standard rates, not what your own contract pays. If you're paid less than the standard rate for your license, ask Aetna's provider line why you aren't on it.</p>
    </section>

    <section id="ladder">
      <h2>One contract, three rates: which one is yours</h2>
      <p>Aetna lists three rates for each practice, and the one that applies is the one for your license: master's level (LCSW, LPC / LMHC, LMFT), nurse practitioner, or doctoral (psychologist, psychiatrist). Florida has two standard sets, one for each region. Georgia has no standard set; it is <a href="#georgia">below</a>, and so is <a href="#california">California</a>.</p>
      <p class="ladder-h">North and central Florida</p>
      <div class="ladder">
        <div>Master's level<b>{money(FLN["masters"])}</b>LCSW, LPC / LMHC, LMFT</div>
        <div>Nurse practitioner<b>{money(FLN["np"])}</b>Psychiatric NP</div>
        <div>Doctoral<b>{money(FLN["doctoral"])}</b>Psychologist, psychiatrist</div>
      </div>
      <p class="ladder-h">South Florida and Tampa Bay</p>
      <div class="ladder">
        <div>Master's level<b>{money(FLS["masters"])}</b>LCSW, LPC / LMHC, LMFT</div>
        <div>Nurse practitioner<b>{money(FLS["np"])}</b>Psychiatric NP</div>
        <div>Doctoral<b>{money(FLS["doctoral"])}</b>Psychologist, psychiatrist</div>
      </div>
      <p class="region" id="region"><b>Which Florida region are you in?</b> It goes by where you practice. North and central Florida is ZIP codes starting 320 to 329, 344 and 347: Jacksonville, St Augustine, Daytona, Tallahassee, the Panhandle and Pensacola, Gainesville, Orlando and Winter Park, Kissimmee, Ocala, the Space Coast and Vero. Everywhere else is south Florida and Tampa Bay: Miami-Dade, Broward, Palm Beach, Tampa, St Petersburg, Sarasota, Fort Myers, Naples, Lakeland and Port St Lucie. Practices on the two sides have the same mix of licenses and contracts of the same ages; the difference is location. A group counts in the region where most of its clinicians practice.</p>
      <p class="sub">The standard rates for 90837, the ones most practices in each region are on. How we worked out which rate goes with which license is in <a href="#method">How we figured this out</a>.</p>
    </section>

    <section id="georgia">
      <h2>Georgia: no single standard rate</h2>
      <p>Georgia has no standard rate the way Florida does: no one rate covers most solo practices. For a 60-minute session (90837), a separate $65 schedule, Georgia's counterpart to Florida's $60, covers about a quarter of master's-level solo practices ({ga_m["below"]} of {ga_m["practices"]}). Most of the rest list between about $99 and $112; the median for all of them is {money(ga_solo_m["median"])}. In this file, rates in metro Atlanta are about the same as in the rest of the state.</p>
      {georgia_table()}
      <p class="sub">Solo practices, 90837. Low and high are the lowest and highest rates at least 11 practices list (or the 10% and 90% marks). Licenses with too few solo practices to show are left out (Georgia has few nurse practitioners and psychiatrists in solo practice).</p>
    </section>

    {ca_section()}

    <section id="standard-rate">
      <h2>How often a solo practice's listed rate is exactly the standard rate: Florida</h2>
      <p>In north and central Florida, Aetna lists exactly its standard rate for 90837, {money(fln_m["standard"])}, for {pct(fln_m["pct_on"])} of master's-level solo practices; {fln_m["above"]} of {fln_m["practices"]:,} list more and {fln_m["below"]} less. In south Florida and Tampa Bay it lists exactly {money(fls_m["standard"])} for {pct(fls_m["pct_on"])}; {fls_m["above"]} of {fls_m["practices"]:,} list more and {fls_m["below"]} less. Georgia has no standard rate to compare against (see <a href="#georgia">Georgia</a>).</p>
      <div class="card">
        <div class="legend"><span><i class="kon"></i>Exactly the standard rate</span><span><i class="kab"></i>More</span>{"" if none_below else '<span><i class="kbe"></i>Less</span>'}</div>
        <h3>North and central Florida · standard {money(FLN["masters"])} master's level</h3>
        {takeit_chart("FL-North")}
        <h3>South Florida and Tampa Bay · standard {money(FLS["masters"])} master's level</h3>
        {takeit_chart("FL-South")}
      </div>
      {takeit_table()}
      <p class="sub">Negotiated rates Aetna lists, not what anyone collected.</p>
      <p>Some Florida contracts list less. A separate Aetna fee schedule lists $60 for master's-level clinicians for a 45-minute session and the same $60 for a 60-minute one ($70 for psychologists). It is the same schedule in every employer plan in this file, not one plan's. It belongs mostly to agencies and group practices, and to long-established independent practices: all but five of the 55 got their NPI in 2005-07, when NPIs were first issued, and only one is newer than 2013. Clinicians who joined those agencies recently are on it too, but almost no independent practice that started recently is.</p>
      <p>Organizations on it with 11 or more Florida clinicians include Aspire Health Partners (Orlando, 166 clinicians), Henderson Behavioral Health (Broward, 147), Alpha Therapy (Arcadia and Bradenton, 74), Cove Behavioral Health (Tampa, 55), Park Place Behavioral Health Care (Kissimmee, 28), Samaritan Counseling Services of the Gulf Coast (Sarasota, 17), Weston Psychological Associates (16), Child and Family Psychologists (Plantation, 16), Presbyterian Counseling Center (Daytona Beach, 14), Adapt Behavioral Services (Maitland, 13) and Guidance Clinic of the Middle Keys (Key West, 12). Aspire and Park Place are in north and central Florida, where the standard rate for independents is {money(FLN["masters"])}.</p>
      <p>If you are independent and were offered $60, ask Aetna which fee schedule and which plans the offer covers, and what the standard rate is for your region.</p>
    </section>

    <section id="by-license">
      <h2>What Aetna lists for each license: solo practices, 90837</h2>
      <p>Each clinician is counted at their practice's rate for their own license. One chart per area, on the same scale. In each Florida chart the dashed line is that region's standard rate for the license. Georgia has no standard rate, so its chart has no line.</p>
      <div class="card">
        <div class="legend"><span><i class="k0"></i>Median</span><span><i class="kb"></i>Middle half</span><span><i class="kr"></i>Standard rate</span></div>
        <h3>North and central Florida</h3>
        {license_chart("FL-North")}
        <h3>South Florida and Tampa Bay</h3>
        {license_chart("FL-South")}
        <h3>Georgia</h3>
        {license_chart("GA")}
      </div>
      <p class="sub">The dot is the median; the bar is the middle half. License groups with too few solo practices to show are left out (Georgia has few nurse practitioners and psychiatrists in solo practice). Exact numbers are in <a href="#table">the table</a>. Negotiated rates Aetna lists, not what anyone collected.</p>
    </section>

    <section id="platforms">
      <h2>What Aetna lists for your platform for your license: Florida, 90837</h2>
      <p>Headway, Alma, Rula and similar platforms hold Aetna contracts for all their clinicians, and the file lists Aetna's rate for the platform for each session. You already know what your platform pays you for an Aetna 60-minute session, so you can put the two side by side. For a master's-level clinician, Aetna lists {money(hw_lo)} or {money(hw_up)} for Headway. Those rates are the same everywhere in Florida: they do not change by region.</p>
      <div class="card">
        <div class="legend"><span><i class="k0"></i>Lower set, or the only one</span><span><i class="k1"></i>Upper set</span></div>
        {platforms_chart()}
      </div>
      {platforms_table()}
      <p class="sub">Headway contracts through nine tax IDs. All of them list the same rates: two sets of three, one per license, and the file doesn't say which set applies to a given session.</p>
      <p class="sub">What Aetna lists for the platform, not what the platform pays you: what a platform passes on to its clinicians is not in the file. Alma and Rula also list two rate sets for every clinician, again without saying which applies. Grow and Tava list one rate per license. Grow and Tava are matched by the name on their tax ID, so they are likely, not certain. Blank cells: the file has no clear rate for that license.</p>
    </section>

    <section id="by-code">
      <h2>Master's level, solo vs group, by billing code</h2>
      <p class="sub">The dot is the median; the bar is the middle half. Dashed line: the region's master's-level standard rate for that code (Florida only; Georgia has none).</p>
      <div class="card">
        <div class="legend"><span><i class="k0"></i>Solo practice</span><span><i class="k1"></i>Group practice</span><span><i class="kb"></i>Middle half</span><span><i class="kr"></i>Standard rate</span></div>
        <h3>North and central Florida</h3>
        {code_chart("FL-North")}
        <h3>South Florida and Tampa Bay</h3>
        {code_chart("FL-South")}
        <h3>Georgia</h3>
        {code_chart("GA")}
      </div>
    </section>

    <section id="cohorts">
      <h2>Are new contracts lower? Master's-level solo practices listed above the standard rate, by NPI year: Florida</h2>
      <p>Share of master's-level solo practices whose listed 90837 rate is above their region's standard rate, grouped by when the clinician's NPI was issued (a rough stand-in for when they started practicing). The number in brackets is how many practices each bar rests on.</p>
      <div class="card">
        <h3>North and central Florida · standard {money(FLN["masters"])}</h3>
        {cohort_chart("FL-North")}
        <h3>South Florida and Tampa Bay · standard {money(FLS["masters"])}</h3>
        {cohort_chart("FL-South")}
      </div>
      <p class="sub">Georgia is left out: it has no standard rate to measure against, and very few master's-level solo practices with NPIs from 2020 on (fewer than {MIN_PRACTICES} in each year group).</p>
    </section>

    <section id="table">
      <h2>Every license and code, solo and group</h2>
      <p class="sub">Rows based on fewer than {MIN_PRACTICES} practices are left out, so no number can point to one clinician. Scroll sideways on a phone.</p>
      <div class="tall">{full_table()}</div>
    </section>

    <section>
      <div class="ask" style="margin-top:0"><b>Want this for your state, your license or another insurer?</b>Email <a href="{ASK}">rates@pablo.health</a> and we'll run it.<span class="ask-2">Want to know if your contract is low? Email <a href="{ASK_CHECK}">rates@pablo.health</a> for a free rate check.</span></div>
      <p class="closing" style="margin-top:22px"><a href="{e(OFFER_END)}">Pablo</a> is the practice software behind this research, built by Kurt for therapists. For the rest of going independent, read <a href="/">The Panel Guide</a>.</p>
    </section>
  </div>

  <footer><div class="wrap">
    <div><b style="color:#f5efe3">The Panel Guide</b> is a free guide from the team at <a href="{e(OFFER)}">Pablo</a>, who make practice software for therapists. Nothing here requires it. Spot something wrong? Tell us at <a href="mailto:guide@pablo.health">guide@pablo.health</a>.</div>
    <div>This is general information, not legal, tax or billing advice. Rates differ by plan, contract and state. Confirm with the payer.</div>
    <div>No cookies. We count anonymous page views with Cloudflare Web Analytics to see whether this is useful.</div>
  </div></footer>
</div>
<script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{{"token": "ecca0ba5a41048279c408a19dabdd888"}}'></script>
</body>
</html>
"""

OUT.write_text(page)
print(f"wrote {OUT.relative_to(ROOT)} ({len(page):,} bytes)")
