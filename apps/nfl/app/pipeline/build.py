# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb>=1.4"]
# ///
"""Open NFL data -> small static JSON shards. Run: uv run pipeline/build.py [--keep-cache]

Sources: nflverse-data (CC-BY-4.0). FTN charting and participation are CC-BY-SA-4.0 and are written to
public/data/ftn only, with credit "FTN Data via nflverse". Writes nothing unless every check passes.
"""
import json, math, re, shutil, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path
import duckdb

ROOT = Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / "pipeline/cache", ROOT / "apps/web/public/data"
BASE = "https://github.com/nflverse/nflverse-data/releases/download"
CUR, PREV = 2026, 2025
FR = {"LA": "LAR", "STL": "LAR", "SD": "LAC", "OAK": "LV", "WSH": "WAS", "JAC": "JAX", "ARZ": "ARI", "BLT": "BAL", "CLV": "CLE", "HST": "HOU", "SL": "LAR"}
fr = lambda t: FR.get(t, t)

def get(path):
    f = CACHE / path.replace("/", "__")
    if not f.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        for k in range(3):
            try:
                with urllib.request.urlopen(f"{BASE}/{path}", timeout=120) as r, open(f.with_suffix(".part"), "wb") as w:
                    shutil.copyfileobj(r, w)
                f.with_suffix(".part").rename(f); break
            except Exception as e:
                if k == 2: raise SystemExit(f"fetch failed: {path}: {e}")
                time.sleep(2)
    return f"'{f}'"

db = duckdb.connect(); db.execute("set memory_limit='3GB'; set threads=4")
def q(s):
    cur = db.execute(s); cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]
FRSQL = "case {c} " + " ".join(f"when '{a}' then '{b}'" for a, b in FR.items()) + " else {c} end"
F = lambda c: FRSQL.format(c=c)

# ---------- plays ----------
for y in (PREV, CUR):
    part = f"read_parquet({get(f'pbp_participation/pbp_participation_{y}.parquet')})" if y == PREV else None
    cov = "p.offense_personnel, p.defense_coverage_type cov, p.defense_man_zone_type mz, p.route" if part else "null::varchar offense_personnel, null::varchar cov, null::varchar mz, null::varchar route"
    db.execute(f"""create table plays{y} as select {y} season, b.week, b.game_id, b.game_id gid, b.play_id::int pn, {F('b.posteam')} team, {F('b.defteam')} def, {F('b.home_team')} home,
      b.qtr::int qtr, b.time clock, b.down::int down, b.ydstogo::int togo, b.yardline_100::int yl, b.half_seconds_remaining hs, b.score_differential::int sd, b.wp,
      b.pass::int pass, b.rush::int rush, b.epa, b.success, b.yards_gained::int yds, b.touchdown::int td, b.first_down::int fd, b.interception::int intc, b.sack::int sack, b."desc" txt, b.run_location rl, b.run_gap rg, b.pass_location pl, b.air_yards ay, b.complete_pass::int cmp, b.receiver_player_id rid, b.rusher_player_id cid, b.passer_player_id pid, b.yards_after_catch yac, b.sack_player_id sk, b.half_sack_1_player_id hs1, b.half_sack_2_player_id hs2, b.qb_hit_1_player_id h1, b.qb_hit_2_player_id h2, b.tackle_for_loss_1_player_id tf1, b.tackle_for_loss_2_player_id tf2, b.solo_tackle_1_player_id so1, b.solo_tackle_2_player_id so2, b.assist_tackle_1_player_id as1, b.assist_tackle_2_player_id as2, b.pass_defense_1_player_id pd1, b.pass_defense_2_player_id pd2, b.interception_player_id ip, f.read_thrown rt,
      f.qb_location loc, f.is_motion mot, f.is_play_action pa, f.is_rpo rpo, f.is_screen_pass scr, f.is_no_huddle nh, f.n_defense_box box, f.n_blitzers blz, f.n_pass_rushers rsh, {cov}
      from read_parquet({get(f'pbp/play_by_play_{y}.parquet')}) b
      left join read_parquet({get(f'ftn_charting/ftn_charting_{y}.parquet')}) f on b.game_id=f.nflverse_game_id and b.play_id=f.nflverse_play_id
      {f"left join {part} p on b.game_id=p.nflverse_game_id and b.play_id=p.play_id" if part else ""}
      where b.pass=1 or b.rush=1""")
db.execute(f"create table plays as select * from plays{PREV} union all by name select * from plays{CUR}")
db.execute(r"create macro cnt(s,k) as coalesce(try_cast(regexp_extract(s, '(\d+) ' || k || '(,|$)', 1) as int), 0)")
db.execute("create macro pers(s) as case when s is null or s='' then null else (cnt(s,'RB')+cnt(s,'FB'))::varchar || cnt(s,'TE')::varchar end")
db.execute("""create table t as select *, pers(offense_personnel) pg,
  case when scr then 'screen' when rpo then 'rpo' when pass=1 and pa then 'play action' when pass=1 then 'dropback' when loc='U' then 'run, under center' else 'run, gun or pistol' end fam,
  case when yl<=5 then 'goal' when yl<=20 then 'red' when down=1 then '1st' when down=2 and togo<=3 then '2s' when down=2 and togo<=6 then '2m' when down=2 then '2l'
       when down=3 and togo<=3 then '3s' when down=3 and togo<=6 then '3m' when down=3 then '3l' when down=4 then '4th' end sit from plays""")

# ---------- checks ----------
def check(ok, msg):
    print(("ok   " if ok else "FAIL ") + msg)
    if not ok: raise SystemExit("stopped: last good data kept")
can = q("select round(100*avg(case when loc='U' then 1 else 0 end),1) v from t where season=2025 and team='CHI'")[0]["v"]
check(abs(can - 46.3) <= 0.1, f"canary: Bears 2025 under center {can} (expect 46.3)")
check(len(q("select distinct team from t where season=2026 and team is not null")) == 32, "32 teams in 2026")
maxweek = q("select max(week) w from t where season=2026")[0]["w"]
# Charting lags the newest games by about two days, so the newest week is not held against it.
jr = q(f"select avg(case when loc is not null then 1 else 0 end) v from t where season=2026 and week<{maxweek}")[0]["v"]
check(jr > 0.95, f"FTN join rate 2026 before week {maxweek} {jr:.3f}")

TEAMS = sorted(r["team"] for r in q("select distinct team from t where season=2026 and team is not null"))

# ---------- identity ----------
OFF = [ # id, label, expr(bool/num), filter, kind, where
  ("uc", "Under center", "loc='U'", "loc is not null", "pct", "ftn"), ("mot", "Pre-snap motion", "mot", "mot is not null", "pct", "ftn"),
  ("pa", "Play action, of pass plays", "pa", "pass=1 and pa is not null", "pct", "ftn"), ("rpo", "Run-pass options", "rpo", "rpo is not null", "pct", "ftn"),
  ("scr", "Screens, of pass plays", "scr", "pass=1 and scr is not null", "pct", "ftn"), ("nh", "No huddle", "nh", "nh is not null", "pct", "ftn"),
  ("npass", "Pass rate, neutral early downs", "pass=1", "down<=2 and qtr<=3 and wp between 0.2 and 0.8", "pct", ""),
  ("deep", "Throws 20+ yards downfield", "ay>=20", "ay is not null", "pct", ""), ("out", "Runs outside the tackles", "rg='end'", "rush=1 and rl is not null", "pct", ""),
  ("p11", "11 personnel", "pg='11'", "pg is not null", "pct", "ftn"), ("p12", "12 personnel", "pg='12'", "pg is not null", "pct", "ftn"),
  ("p13", "13 personnel", "pg='13'", "pg is not null", "pct", "ftn"), ("p21", "21 personnel", "pg='21'", "pg is not null", "pct", "ftn"),
  ("epa", "Expected points per play", "epa", "epa is not null", "num", ""), ("suc", "Successful plays", "success=1", "success is not null", "pct", ""),
]
DEF = [
  ("blz", "Blitz rate", "blz>0", "pass=1 and blz is not null", "pct", "ftn"), ("r5", "Five or more rushers", "rsh>=5", "pass=1 and rsh is not null and rsh>0", "pct", "ftn"),
  ("box8", "Eight or more in the box", "box>=8", "box is not null and box>0", "pct", "ftn"),
  ("man", "Man coverage", "mz='MAN_COVERAGE'", "mz in ('MAN_COVERAGE','ZONE_COVERAGE')", "pct", "ftn"),
  *[(k, n, f"cov='{v}'", "cov is not null and cov not in ('COMBO','BLOWN')", "pct", "ftn") for k, n, v in
    [("c0", "Cover 0", "COVER_0"), ("c1", "Cover 1", "COVER_1"), ("c2", "Cover 2", "COVER_2"), ("c2m", "2-man", "2_MAN"), ("c3", "Cover 3", "COVER_3"), ("c4", "Quarters", "COVER_4"), ("c6", "Cover 6", "COVER_6")]],
  ("depa", "Expected points allowed per play", "epa", "epa is not null", "num", ""), ("dsuc", "Successful plays allowed", "success=1", "success is not null", "pct", ""),
]
def identity(defs, side):
    out = defaultdict(lambda: defaultdict(dict))
    for id_, label, expr, filt, kind, lic in defs:
        e = f"case when {expr} then 1.0 else 0.0 end" if kind == "pct" else expr
        for y in (PREV, CUR):
            rows = q(f"select {side} team, count(*) n, avg({e}) v from t where season={y} and {filt} and {side} is not null group by 1")
            if len(rows) < 32: continue
            lg = q(f"select avg({e}) v from t where season={y} and {filt}")[0]["v"]
            for i, r in enumerate(sorted(rows, key=lambda r: -r["v"])):
                if r["n"] >= 100: out[r["team"]][id_][y] = [round(r["v"], 4), round(lg, 4), i + 1, r["n"]]
    return out
oid, did = identity(OFF, "team"), identity(DEF, "def")

# ---------- call sheet ----------
SITS = ["1st", "2s", "2m", "2l", "3s", "3m", "3l", "4th", "red", "goal"]
FAMS = ["run, under center", "run, gun or pistol", "play action", "dropback", "screen", "rpo"]
def sheet(where):
    cells = defaultdict(dict)
    for r in q(f"select sit, fam, count(*) n from t where sit is not null and {where} group by 1,2"): cells[r["sit"]][r["fam"]] = r["n"]
    return {s: [cells[s].get(f, 0) for f in FAMS] for s in SITS}
lgsheet = {y: sheet(f"season={y}") for y in (PREV, CUR)}

# ---------- rosters, depth, numbers ----------
roster = q(f"""select {F('team')} team, full_name name, try_cast(jersey_number as int) num, coalesce(depth_chart_position, position) pos, position grp, status, birth_date::varchar born, height::varchar ht, try_cast(weight as int) wt, college, years_exp::int exp, draft_number::int pick, draft_club, entry_year::int entry, gsis_id id
  from read_parquet({get(f'rosters/roster_{CUR}.parquet')}) where status in ('ACT','RES','INA','DEV','EXE','PUP','SUS')""") if "draft_number" in [r["column_name"] for r in q(f"describe select * from read_parquet({get(f'rosters/roster_{CUR}.parquet')})")] else q(f"""select {F('team')} team, full_name name, try_cast(jersey_number as int) num, coalesce(depth_chart_position, position) pos, position grp, status, birth_date::varchar born, height::varchar ht, try_cast(weight as int) wt, college, years_exp::int exp, null::int pick, draft_club, entry_year::int entry, gsis_id id
  from read_parquet({get(f'rosters/roster_{CUR}.parquet')}) where status in ('ACT','RES','INA','DEV','EXE','PUP','SUS')""")
check(all(40 <= sum(1 for r in roster if r["team"] == t) <= 110 for t in TEAMS), "roster sizes")
pk = {r["gsis_id"]: r for r in q(f"select gsis_id, draft_year::int y, draft_round::int rd, draft_pick::int pk, draft_team tm from read_parquet({get('players/players.parquet')}) where gsis_id is not null")}
dc = q(f"""with d as (select * from read_parquet({get(f'depth_charts/depth_charts_{CUR}.parquet')})) select {F('team')} team, pos_grp g, pos_abb pos, pos_slot slot, pos_rank rk, player_name name, gsis_id id from d where dt=(select max(dt) from d) and player_name is not null order by team, g, slot, rk""")
files = ", ".join(get(f"weekly_rosters/roster_weekly_{y}.parquet") for y in range(2002, CUR + 1))
wall = q(f"""select {F('team')} team, try_cast(jersey_number as int) num, full_name name, max(position) pos, min(season)::int a, max(season)::int b, count(*) filter (where status='ACT') wk
  from read_parquet([{files}], union_by_name=true) where try_cast(jersey_number as int) is not null and full_name is not null group by 1,2,3 having count(*) filter (where status='ACT')>=1""")
bn = {r["num"] for r in wall if r["team"] == "CHI"}
# 100 numbers less 14 retired, plus 89 (retired only in 2013) = 87 worn by an active Bear since 2002.
check(85 <= len(bn) <= 88, f"Bears numbers worn by active players since 2002: {len(bn)}")

# ---------- games ----------
games = q(f"""select game_id gid, season::int as season, game_type gt, week::int as week, gameday::varchar d, {F('away_team')} a, {F('home_team')} h, away_score::int ap, home_score::int hp, away_coach ac, home_coach hc, stadium, roof, surface, div_game::int dv, away_qb_name aq, home_qb_name hq
  from read_parquet({get('schedules/games.parquet')})""")
# ---------- draft ----------
def dfr(code, y):
    m = {"GNB": "GB", "KAN": "KC", "NWE": "NE", "NOR": "NO", "SFO": "SF", "TAM": "TB", "LVR": "LV", "RAI": "LV", "OAK": "LV", "SDG": "LAC", "LAC": "LAC", "RAM": "LAR", "LAR": "LAR", "PHO": "ARI", "CRD": "ARI", "CLT": "IND", "OTI": "TEN", "HTX": "HOU", "RAV": "BAL", "JAX": "JAX", "WSH": "WAS"}
    if code == "STL": return "ARI" if y < 1988 else "LAR"
    if code == "HOU": return "TEN" if y < 1997 else "HOU"
    if code == "BAL": return "IND" if y < 1984 else "BAL"
    return m.get(code, code)
draft = q(f"select season::int y, round::int rd, pick::int pk, team, pfr_player_name name, position pos, college, hof, allpro::int ap, probowls::int pb, games::int g, w_av::int av from read_parquet({get('draft_picks/draft_picks.parquet')})")
for r in draft: r["team"] = dfr(r["team"], r["y"])
check(not ({r["team"] for r in draft} - set(TEAMS)), f"draft team codes map: {sorted({r['team'] for r in draft} - set(TEAMS))}")
# Old codes (STL, SD, OAK) share a key with the current team, so the current row has to win.
teams_meta = {}
for r in sorted(q(f"select * from read_parquet({get('teams/teams_colors_logos.parquet')})"), key=lambda r: r["team_abbr"] in ("LA", "LAR") or r["team_abbr"] == fr(r["team_abbr"])): teams_meta[fr(r["team_abbr"])] = r
check([teams_meta[t]["team_name"] for t in ("LAR", "LAC", "LV")] == ["Los Angeles Rams", "Los Angeles Chargers", "Las Vegas Raiders"], "moved teams carry their current names")

# ---------- write to temp, then swap ----------
TMP = OUT.with_name("data.next")
shutil.rmtree(TMP, ignore_errors=True); (TMP / "team").mkdir(parents=True); (TMP / "ftn").mkdir()
W = lambda p, o: (TMP / p).write_text(json.dumps(o, separators=(",", ":"), ensure_ascii=False, default=str))
rnd = lambda v, k=3: None if v is None or (isinstance(v, float) and math.isnan(v)) else round(v, k)
records = defaultdict(dict)
for g in games:
    if g["hp"] is None: continue
    for me, op, mp, oppt, co in ((g["h"], g["a"], g["hp"], g["ap"], g["hc"]), (g["a"], g["h"], g["ap"], g["hp"], g["ac"])):
        s = records[me].setdefault(g["season"], {"w": 0, "l": 0, "t": 0, "coach": co, "post": None, "pf": 0, "pa": 0})
        if g["gt"] == "REG":
            s["w" if mp > oppt else "l" if mp < oppt else "t"] += 1; s["pf"] += mp; s["pa"] += oppt; s["coach"] = co
        else: s["post"] = {"WC": "Wild card", "DIV": "Divisional", "CON": "Conference title game", "SB": "Won Super Bowl" if mp > oppt else "Lost Super Bowl"}[g["gt"]]
LANES = [("left", "end"), ("left", "tackle"), ("left", "guard"), ("middle", None), ("right", "guard"), ("right", "tackle"), ("right", "end")]
def lanes(where):
    rows = {(r["rl"], r["rg"] if r["rl"] != "middle" else None): r for r in q(f"select rl, case when rl='middle' then null else rg end rg, count(*) n, avg(yds) y, avg(epa) e from t where rush=1 and rl is not null and {where} group by 1,2")}
    return [[rows.get(k, {"n": 0})["n"], rnd(rows.get(k, {}).get("y"), 2), rnd(rows.get(k, {}).get("e"), 3)] for k in LANES]
def throws(where):
    g = {(r["d"], r["pl"]): r for r in q(f"select case when ay<0 then 0 when ay<10 then 1 when ay<20 then 2 else 3 end d, pl, count(*) n, avg(cmp) c from t where pass=1 and ay is not null and pl is not null and {where} group by 1,2")}
    return [[[g.get((d, s), {"n": 0})["n"], rnd(g.get((d, s), {}).get("c"), 2)] for s in ("left", "middle", "right")] for d in range(4)]
def routes(where): return {r["route"]: r["n"] for r in q(f"select route, count(*) n from t where route is not null and route<>'' and {where} group by 1 order by 2 desc")}
lgl = {"lanes": lanes("season=2026"), "throws": throws("season=2026"), "routes": routes("season=2025")}
idx = []
for tm in TEAMS:
    m = teams_meta[tm]
    ros = []
    for r in sorted((r for r in roster if r["team"] == tm), key=lambda r: (r["status"] not in ("ACT", "INA"), r["num"] if r["num"] is not None else 999)):
        p = pk.get(r["id"]) or {}
        ros.append({"n": r["num"], "name": r["name"], "pos": r["pos"], "grp": r["grp"], "st": r["status"], "born": (r["born"] or "")[:10], "ht": r["ht"], "wt": r["wt"], "col": r["college"], "exp": r["exp"], "dy": p.get("y"), "rd": p.get("rd"), "pk": p.get("pk"), "dt": fr(p["tm"]) if p.get("tm") else None, "id": r["id"]})
    dep = defaultdict(list)
    for r in (r for r in dc if r["team"] == tm): dep[r["g"]].append([r["pos"], r["slot"], r["rk"], r["name"]])
    nums = defaultdict(list)
    for r in sorted((r for r in wall if r["team"] == tm), key=lambda r: -r["wk"]):
        if len(nums[r["num"]]) < 14: nums[r["num"]].append([r["name"], r["pos"], r["a"], r["b"], r["wk"]])
    sch = [{"w": g["week"], "gt": g["gt"], "d": g["d"], "opp": g["a"] if g["h"] == tm else g["h"], "home": g["h"] == tm, "us": g["hp"] if g["h"] == tm else g["ap"], "them": g["ap"] if g["h"] == tm else g["hp"], "div": g["dv"], "st": g["stadium"], "id": g["gid"]} for g in games if g["season"] == CUR and tm in (g["a"], g["h"])]
    W(f"team/{tm}.json", {"team": tm, "roster": ros, "depth": dep, "numbers": nums, "schedule": sch, "seasons": records[tm],
      "draft": [[r["y"], r["rd"], r["pk"], r["name"], r["pos"], r["college"], 1 if r["hof"] else 0, r["ap"] or 0, r["pb"] or 0, r["g"] or 0] for r in sorted((r for r in draft if r["team"] == tm), key=lambda r: (-r["y"], r["pk"]))]})
    ex = {}
    for s in SITS:
        ex[s] = [[r["week"], r["def"], 1 if r["home"] == tm else 0, r["qtr"], r["clock"], r["down"], r["togo"], r["yl"], r["sd"], r["fam"], r["yds"], rnd(r["epa"], 2), re.sub(r"^\(.*?\) ", "", r["txt"] or "")[:190], r["gid"], r["pn"]]
                 for r in q(f"select * from t where season=2026 and team='{tm}' and sit='{s}' and down is not null and txt not like '%Penalty%' and txt not like '%PENALTY%' order by week desc, qtr desc, clock asc limit 8")]
    W(f"ftn/{tm}.json", {"team": tm, "off": oid[tm], "def": did[tm], "sheet": {y: sheet(f"season={y} and team='{tm}'") for y in (PREV, CUR)}, "plays": ex,
      "lanes": lanes(f"season=2026 and team='{tm}'"), "throws": throws(f"season=2026 and team='{tm}'"), "routes": routes(f"season=2025 and team='{tm}'")})
    rec = records[tm].get(CUR, {"w": 0, "l": 0, "t": 0, "coach": ""})
    nxt = next((s for s in sorted(sch, key=lambda s: s["d"]) if s["us"] is None), None)
    idx.append({"t": tm, "name": m["team_name"], "nick": m["team_nick"], "div": m["team_division"], "c1": m["team_color"], "c2": m["team_color2"], "w": rec["w"], "l": rec["l"], "tie": rec["t"], "coach": rec["coach"], "pf": rec.get("pf", 0), "pa": rec.get("pa", 0), "next": nxt})
W("teams.json", idx)
W("players.json", [[r["name"], r["team"], r["num"], r["pos"], r["id"]] for r in sorted(roster, key=lambda r: r["name"]) if r["status"] in ("ACT", "INA", "RES")])

# ---------- roles and signature calls ----------
NAME = {r["id"]: r for r in roster}
def who(pid): return NAME.get(pid)
def ok_(pid, tm):
    r = NAME.get(pid); return bool(r and r["team"] == tm and r["status"] in ("ACT", "INA"))
rec = defaultdict(list)
for r in q("""select team, rid id, count(*) tgt, sum(cmp) rec, sum(case when cmp=1 then yds else 0 end) yds, sum(case when td=1 and cmp=1 then 1 else 0 end) td, avg(ay) adot, avg(case when ay>=0 and not coalesce(scr,false) then case when pl='middle' then 1.0 else 0 end end) mid, sum(case when ay>=0 and not coalesce(scr,false) then 1 else 0 end) real_, avg(case when ay>=0 and not coalesce(scr,false) then ay end) radot,
   sum(case when ay>=20 then 1 else 0 end) deep, sum(case when ay<0 then 1 else 0 end) beh, sum(case when down=3 then 1 else 0 end) t3, sum(case when yl<=20 then 1 else 0 end) rz, sum(case when rt='1' then 1 else 0 end) fr1,
   sum(case when scr then 1 else 0 end) scr, sum(case when pa then 1 else 0 end) pa, sum(case when hs<=120 then 1 else 0 end) tm2, avg(case when cmp=1 then yac end) yac from t where season=2026 and rid is not null and team is not null group by 1,2"""): rec[r["team"]].append(r)
car = defaultdict(list)
for r in q("""select team, cid id, count(*) n, avg(yds) ypc, avg(case when loc='U' then 1.0 else 0 end) uc, sum(case when (down>=3 and togo<=2) or yl<=5 then 1 else 0 end) sh, sum(case when yl<=5 then 1 else 0 end) gl, sum(td) td, sum(case when down=3 then 1 else 0 end) t3 from t where season=2026 and rush=1 and cid is not null group by 1,2"""): car[r["team"]].append(r)
pas = defaultdict(list)
for r in q("select team, pid id, count(*) n, avg(case when pa then 1.0 else 0 end) pa, avg(case when loc='U' then 1.0 else 0 end) uc, avg(ay) adot, sum(case when ay>=20 then 1 else 0 end) deep, sum(td) td, sum(intc) ic from t where season=2026 and pass=1 and pid is not null group by 1,2"): pas[r["team"]].append(r)
D = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
def add(col, key, w=1.0, where="true"):
    for r in q(f"select def tm, {col} id, count(*) n from t where season=2026 and {col} is not null and {where} group by 1,2"): D[r["tm"]][r["id"]][key] += r["n"] * w
add("sk", "sk"); add("hs1", "sk", 0.5); add("hs2", "sk", 0.5); add("h1", "hit"); add("h2", "hit"); add("tf1", "tfl"); add("tf2", "tfl", 1.0)
for c in ("so1", "so2", "as1", "as2"): add(c, "tk"); add(c, "stop", 1.0, "rush=1 and yds<=2")
for c in ("pd1", "pd2"): add(c, "pd")
add("ip", "int")
for r in q("select def tm, id, avg(yds) dep, count(*) n from (select def, so1 id, yds from t where season=2026 and so1 is not null union all select def, as1, yds from t where season=2026 and as1 is not null) group by 1,2"): D[r["tm"]][r["id"]]["dep"] = r["dep"]; D[r["tm"]][r["id"]]["depn"] = r["n"]
ret = defaultdict(list)
for kind, col in (("pr", "punt_returner_player_id"), ("kr", "kickoff_returner_player_id")):
    for r in q(f"select {F('return_team')} tm, {col} id, count(*) n, avg(return_yards) y from read_parquet({get('pbp/play_by_play_2026.parquet')}) where {col} is not null and return_yards is not null group by 1,2"): ret[(r["tm"], kind)].append(r)
elig = defaultdict(lambda: defaultdict(int))
for r in q("select team, txt from t where season=2026 and txt like '%reported in as eligible%'"):
    for n in re.findall(r"(\d+)-[A-Z][A-Za-z.'\- ]+? reported in as eligible", r["txt"] or ""): elig[r["team"]][int(n)] += 1
PC = lambda v: f"{round(100 * v)}%"
def pos(pid): return (NAME.get(pid) or {}).get("pos") or ""
RBP, WRP, TEP = {"RB", "FB", "HB"}, {"WR"}, {"TE"}
DLP, LBP, SP, CBP = {"DE", "DT", "NT", "DL", "EDGE"}, {"LB", "ILB", "MLB", "OLB"}, {"S", "FS", "SS", "DB"}, {"CB", "NB", "DB"}

def roles_for(tm):
    out = []
    def put(id_, side, title, job, cands, stat, floor=None, link=None, n=1):
        """cands sorted best first; holder is the best man available now, the rest are listed behind him."""
        cands = [c for c in cands if who(c["id"]) and who(c["id"])["team"] == tm and (floor is None or floor(c))]
        if not cands: return
        avail = [c for c in cands if ok_(c["id"], tm)]
        if not avail: return
        P = lambda c: {"name": who(c["id"])["name"], "n": who(c["id"])["num"], "pos": pos(c["id"]), "stat": stat(c), "out": not ok_(c["id"], tm)}
        out.append({"id": id_, "side": side, "title": title, "job": job, "who": [P(c) for c in avail[:n]], "next": [P(c) for c in cands if c not in avail[:n]][:2], "link": link})
    R, C, P_ = rec[tm], car[tm], pas[tm]
    tt = sum(r["tgt"] for r in R) or 1; tc = sum(r["n"] for r in C) or 1
    by = lambda l, k: sorted(l, key=k, reverse=True)
    isp = lambda S: (lambda c: pos(c["id"]) in S)
    put("qb", "off", "Quarterback", "Runs the show.", by(P_, lambda r: r["n"]), lambda r: f"{r['n']} throws, {PC(r['pa'] or 0)} off play action, {(r['adot'] or 0):.1f} yards in the air", link="position/qb")
    backs = [c for c in C if pos(c["id"]) in RBP]
    put("lead-back", "off", "Lead back", "Gets the most carries.", by(backs, lambda r: r["n"]), lambda r: f"{r['n']} carries, {PC(r['n']/tc)} of the team's, {(r['ypc'] or 0):.1f} a carry", link="position/rb")
    put("change-back", "off", "Second back", "Next man in the rotation.", by(backs, lambda r: r["n"])[1:], lambda r: f"{r['n']} carries, {(r['ypc'] or 0):.1f} a carry", link="position/rb")
    put("short-back", "off", "Short yardage and goal line", "Third or fourth and 2 or less, and inside the 5.", by(C, lambda r: r["sh"]), lambda r: f"{int(r['sh'])} short carries, {int(r['gl'])} inside the 5", lambda r: r["sh"] >= 4, "position/rb")
    rb = {r["id"]: r for r in R if pos(r["id"]) in RBP}
    put("third-back", "off", "Passing-down back", "The back thrown to on third down and in two-minute.", by(list(rb.values()), lambda r: r["t3"] + r["tm2"]), lambda r: f"{int(r['t3'])} third-down targets, {r['tgt']} in all", lambda r: r["t3"] + r["tm2"] >= 4, "position/rb")
    fb = [{"id": r["id"], "n": next((c["n"] for c in C if c["id"] == r["id"]), 0), "t": next((c["tgt"] for c in R if c["id"] == r["id"]), 0)} for r in roster if r["team"] == tm and r["pos"] == "FB" and r["status"] in ("ACT", "INA")]
    put("fullback", "off", "Fullback", "Lead blocker out of the backfield.", fb, lambda r: f"Listed at fullback, {r['n'] + r['t']} touches and targets", link="position/fb")
    put("first-read", "off", "First read", "Most throws charted as the quarterback's first read.", by(R, lambda r: r["fr1"]), lambda r: f"{int(r['fr1'])} first-read targets, {PC(r['tgt']/tt)} of all targets", lambda r: r["fr1"] >= 8, "position/wr-x")
    put("chain", "off", "Third-down target", "Where the ball goes to move the chains.", by(R, lambda r: r["t3"]), lambda r: f"{int(r['t3'])} third-down targets", lambda r: r["t3"] >= 4, "position/slot")
    put("deep", "off", "Deep threat", "Most targets 20 or more yards downfield.", by(R, lambda r: r["deep"]), lambda r: f"{int(r['deep'])} deep targets, {(r['adot'] or 0):.1f} yards average depth", lambda r: r["deep"] >= 4, "route/go")
    wr = [r for r in R if pos(r["id"]) in WRP and r["real_"] >= 15]
    mid = by(wr, lambda r: r["mid"] or 0)
    put("middle", "off", "Works the middle", "Receiver with the highest share of targets between the numbers. Closest thing to a slot in this data.", mid, lambda r: f"{PC(r['mid'] or 0)} of {int(r['real_'])} downfield targets over the middle", link="position/slot")
    put("outside", "off", "Works the sideline", "Receiver with the highest share of targets outside. Closest thing to an X or Z in this data.", mid[::-1], lambda r: f"{PC(1-(r['mid'] or 0))} of {int(r['real_'])} downfield targets outside, {(r['radot'] or 0):.1f} deep on average", link="position/wr-x")
    put("te1", "off", "Receiving tight end", "Tight end with the most targets.", by([r for r in R if pos(r["id"]) in TEP], lambda r: r["tgt"]), lambda r: f"{r['tgt']} targets, {int(r['yds'] or 0)} yards", link="position/te")
    put("te2", "off", "Second tight end", "Next tight end by targets, and usually more of a blocker.", by([r for r in R if pos(r["id"]) in TEP], lambda r: r["tgt"])[1:], lambda r: f"{r['tgt']} targets", link="position/te")
    put("screen", "off", "Screen man", "Most screens thrown his way.", by(R, lambda r: r["scr"]), lambda r: f"{int(r['scr'])} screens, {(r['yac'] or 0):.1f} after the catch", lambda r: r["scr"] >= 4, "pass/rb-screen")
    put("redzone", "off", "Red-zone target", "Most targets inside the 20.", by(R, lambda r: r["rz"]), lambda r: f"{int(r['rz'])} red-zone targets, {int(r['td'] or 0)} touchdowns", lambda r: r["rz"] >= 4, "position/te")
    put("yac", "off", "After the catch", "Most yards after catch per reception, 15 or more catches.", by([r for r in R if (r["rec"] or 0) >= 15 and r["yac"]], lambda r: r["yac"]), lambda r: f"{(r['yac'] or 0):.1f} a catch on {int(r['rec'])}", link="route/drag")
    put("gadget", "off", "Gadget runner", "Receiver or tight end who gets handed the ball.", by([c for c in C if pos(c["id"]) in WRP | TEP], lambda r: r["n"]), lambda r: f"{r['n']} carries, {(r['ypc'] or 0):.1f} each", lambda r: r["n"] >= 3, "run/toss-sweep")
    dch = [r for r in dc if r["team"] == tm]
    for p_, ti, ln in (("LT", "Left tackle", "ot"), ("LG", "Left guard", "og"), ("C", "Center", "c"), ("RG", "Right guard", "og"), ("RT", "Right tackle", "ot")):
        put("ol-" + p_.lower(), "off", ti, "First on the depth chart.", [{"id": r["id"]} for r in sorted((r for r in dch if r["pos"] == p_ and "WR" in r["g"]), key=lambda r: r["rk"])], lambda r: "Depth chart", link=f"position/{ln}")
    six = [{"id": r["id"], "n": elig[tm][r["num"]]} for r in roster if r["team"] == tm and r["num"] in elig[tm] and r["pos"] in ("T", "G", "C", "OT", "OG", "OL", "DT", "DL")]
    put("sixth", "off", "Sixth lineman", "Reports as eligible to give them an extra blocker.", by(six, lambda r: r["n"]), lambda r: f"Announced as eligible on {r['n']} run and pass plays", lambda r: r["n"] >= 4, "personnel/p13")
    E = [dict(v, id=k) for k, v in D[tm].items()]
    g = lambda r, k: r.get(k, 0) or 0
    rush = lambda r: g(r, "sk") + 0.5 * g(r, "hit")
    rs = lambda r: f"{g(r,'sk'):g} sacks, {int(g(r,'hit'))} hits on the passer"
    edge = [r for r in E if pos(r["id"]) in {"DE", "OLB", "EDGE"}]
    put("edge", "def", "Edge rushers", "The two outside rushers with the most sacks and hits.", by(edge, rush), rs, lambda r: rush(r) > 0.9, "position/edge", 2)
    put("inside", "def", "Interior rusher", "Tackle who gets to the passer most.", by([r for r in E if pos(r["id"]) in {"DT", "NT", "DL"}], rush), rs, lambda r: rush(r) > 0.4, "position/dt")
    put("runstop", "def", "Run stopper up front", "Lineman with the most run tackles for 2 yards or less.", by([r for r in E if pos(r["id"]) in DLP], lambda r: g(r, "stop")), lambda r: f"{int(g(r,'stop'))} run stops, {int(g(r,'tfl'))} tackles for loss", lambda r: g(r, "stop") >= 4, "position/dt")
    lbs = by([r for r in E if pos(r["id"]) in {"LB", "ILB", "MLB"} or (pos(r["id"]) == "OLB" and rush(r) < 3 and g(r, "tk") > 25)], lambda r: g(r, "tk"))
    put("lb1", "def", "Every-down linebacker", "Most tackles. Often the Mike.", lbs, lambda r: f"{int(g(r,'tk'))} tackles, {int(g(r,'stop'))} run stops", link="position/mike")
    put("lb2", "def", "Second linebacker", "Next in tackles. Often the Will.", lbs[1:], lambda r: f"{int(g(r,'tk'))} tackles, {int(g(r,'pd'))} passes defended", link="position/will")
    put("blitzer", "def", "Blitzer", "Off-ball player with the most sacks and hits.", by([r for r in E if pos(r["id"]) in {"LB", "ILB", "MLB"} | SP | CBP], rush), rs, lambda r: rush(r) >= 1, "coverage/firezone")
    put("nickel", "def", "Nickel", "First at nickel on the depth chart.", [{"id": r["id"], **D[tm].get(r["id"], {})} for r in sorted((r for r in dch if r["pos"] == "NB"), key=lambda r: r["rk"])], lambda r: f"Depth chart, {int(g(r,'tk'))} tackles, {int(g(r,'pd'))} passes defended", link="position/nickel")
    for p_, ti in (("LCB", "Left corner"), ("RCB", "Right corner")):
        put(p_.lower(), "def", ti, "First on the depth chart.", [{"id": r["id"], **D[tm].get(r["id"], {})} for r in sorted((r for r in dch if r["pos"] == p_), key=lambda r: r["rk"])], lambda r: f"Depth chart, {int(g(r,'pd'))} passes defended, {int(g(r,'int'))} picks", link="position/cb")
    saf = [r for r in E if pos(r["id"]) in SP and g(r, "depn") >= 12]
    put("deepS", "def", "Deep safety", "Safety whose tackles come furthest downfield.", by(saf, lambda r: g(r, "dep")), lambda r: f"Tackles after {g(r,'dep'):.1f} yards on average, {int(g(r,'depn'))} of them", link="position/fs")
    put("boxS", "def", "Box safety", "Safety with the most run stops.", by(saf, lambda r: g(r, "stop")), lambda r: f"{int(g(r,'stop'))} run stops, tackles after {g(r,'dep'):.1f} yards", lambda r: g(r, "stop") >= 2, "position/ss")
    put("hawk", "def", "Ball hawk", "Most picks and passes defended.", by(E, lambda r: 2 * g(r, "int") + g(r, "pd")), lambda r: f"{int(g(r,'int'))} picks, {int(g(r,'pd'))} passes defended", lambda r: g(r, "pd") >= 2, "position/cb")
    for p_, ti in (("PK", "Kicker"), ("P", "Punter"), ("LS", "Long snapper")):
        put(p_.lower(), "st", ti, "First on the depth chart.", [{"id": r["id"]} for r in sorted((r for r in dch if r["pos"] == p_), key=lambda r: r["rk"])], lambda r: "Depth chart")
    for k, ti in (("pr", "Punt returner"), ("kr", "Kick returner")):
        put(k, "st", ti, "Most returns this season.", by(ret[(tm, k)], lambda r: r["n"]), lambda r: f"{r['n']} returns, {r['y']:.1f} a return")
    return out

# Signature calls: feature combinations a team uses far more than the other 31.
db.execute("""create table s as select *, case loc when 'U' then 'Under center' when 'S' then 'Shotgun' when 'P' then 'Pistol' end lc, case when mot then 'motion' else 'no motion' end mo,
  case when rush=1 and rl is not null then case when rl='middle' then 'up the middle' when rg='end' then 'outside ' || rl when rg='tackle' then 'off ' || rl || ' tackle' else 'off ' || rl || ' guard' end end ln,
  case when rush=1 and rl is not null then case when rl='middle' then 'run up the middle' when rg='end' then 'run outside' when rg='tackle' then 'run off tackle' else 'run off guard' end end lg_,
  case when pass=1 and ay is not null then case when ay<0 then 'behind the line' when ay<10 then 'short' when ay<20 then 'intermediate' else 'deep' end end dp,
  case when pass=1 and pl is not null then case when pl='middle' then 'middle' else 'sideline' end end fs_, case when pass=1 then fam end pf, case when down=3 or down=4 then 'third and fourth down' when yl<=20 then 'red zone' when down in (1,2) then 'early downs' end dg,
  case when pass=1 and rsh>=6 then 'six or more rushers' when pass=1 and rsh=5 then 'five rushers' when pass=1 and rsh=4 then 'four rushers' when pass=1 and rsh between 1 and 3 then 'three or fewer rushers' end rg_,
  case when box>=8 then 'eight or more in the box' when box=7 then 'seven in the box' when box between 1 and 6 then 'six or fewer in the box' end bx,
  case cov when 'COVER_0' then 'Cover 0' when 'COVER_1' then 'Cover 1' when 'COVER_2' then 'Cover 2' when '2_MAN' then '2-man' when 'COVER_3' then 'Cover 3' when 'COVER_4' then 'Quarters' when 'COVER_6' then 'Cover 6' end cv, case route when '' then null else lower(route) end rt_ from t where fam is not null""")
COMBOS = {2026: [("lg_",), ("lc", "lg_"), ("lc", "mo", "lg_"), ("lc", "ln"), ("pf", "lc"), ("pf", "dp"), ("pf", "dp", "fs_"), ("pf", "lc", "dp"), ("pf", "lc", "dp", "fs_"), ("pf", "mo", "dp"), ("lc", "mo")],
          2025: [("rt_",), ("rt_", "pf"), ("rt_", "pf", "lc"), ("rt_", "pg"), ("pg", "pf"), ("pg", "lg_"), ("pg", "lc")]}
DCOMBOS = {2026: [("rg_",), ("rg_", "dg"), ("bx",), ("bx", "dg")], 2025: [("cv",), ("cv", "dg"), ("cv", "rg_")]}
CVLIB = {"Cover 0": "c0", "Cover 1": "c1", "Cover 2": "c2", "2-man": "c2man", "Cover 3": "c3", "Quarters": "c4", "Cover 6": "c6"}
LIB = {"run outside": ["outside-zone", "toss-sweep", "counter"], "run off tackle": ["power", "counter", "outside-zone"], "run off guard": ["inside-zone", "duo", "power"], "run up the middle": ["inside-zone", "duo", "iso"]}
RLIB = {"post": ["mills", "shallow"], "in/dig": ["levels", "dagger", "mills"], "shallow cross/drag": ["mesh", "shallow"], "corner": ["smash", "snag"], "slant": ["slant-flat"], "go": ["four-verts"], "quick out": ["stick", "curl-flat"], "deep out": ["flood", "four-verts"], "hitch/curl": ["curl-flat", "smash"], "screen": ["rb-screen"], "swing": ["y-cross"], "texas/angle": ["mesh"], "wheel": ["mesh"]}
def libs(v):
    if v.get("cv"): return [CVLIB[v["cv"]]]
    if v.get("rg_"): return ["firezone", "c1", "c0"] if v["rg_"].startswith(("five", "six")) else []
    if v.get("bx"): return ["c3", "c1"] if v["bx"].startswith("eight") else []
    if v.get("rt_"): return RLIB.get(v["rt_"], [])
    if v.get("lg_") or v.get("ln"):
        k = v.get("lg_") or ("run outside" if "outside" in v["ln"] else "run off tackle" if "tackle" in v["ln"] else "run off guard" if "guard" in v["ln"] else "run up the middle")
        return LIB[k]
    f, d, sd, lc = v.get("pf"), v.get("dp"), v.get("fs_"), v.get("lc")
    if f == "screen": return ["rb-screen"]
    if f == "rpo": return ["slant-flat", "stick", "inside-zone"]
    if f == "play action": return (["boot"] if lc == "Under center" else []) + (["mills", "y-cross"] if d in ("deep", "intermediate", None) else ["flood"])
    if d == "behind the line": return ["rb-screen"]
    if d == "short": return ["mesh", "shallow", "stick"] if sd == "middle" else ["slant-flat", "curl-flat", "stick"]
    if d == "intermediate": return ["levels", "dagger", "y-cross"] if sd == "middle" else ["smash", "flood", "curl-flat"]
    if d == "deep": return ["four-verts", "mills"] if sd == "middle" else ["four-verts", "smash"]
    return []
def label(v):
    bits = []
    if v.get("pg"): bits.append(f"{v['pg']} personnel")
    if v.get("lc"): bits.append(v["lc"].lower())
    if v.get("mo"): bits.append("with motion" if v["mo"] == "motion" else "no motion")
    if v.get("ln"): bits.append("run " + v["ln"])
    if v.get("lg_"): bits.append(v["lg_"])
    if v.get("pf"): bits.append({"dropback": "dropback pass", "rpo": "run-pass option"}.get(v["pf"], v["pf"]))
    if v.get("dp"): bits.append(v["dp"])
    if v.get("fs_"): bits.append("over the middle" if v["fs_"] == "middle" else "to a sideline")
    if v.get("rt_"): bits.append(f"{v['rt_']} route")
    if v.get("cv"): bits.append(v["cv"])
    if v.get("rg_"): bits.append(v["rg_"])
    if v.get("bx"): bits.append(v["bx"])
    if v.get("dg"): bits.append("on " + v["dg"] if v["dg"] != "red zone" else "in the red zone")
    t_ = ", ".join(bits); return t_[0].upper() + t_[1:]
sigs = defaultdict(lambda: {2026: [], 2025: []}); dsigs = defaultdict(lambda: {2026: [], 2025: []}); never = defaultdict(list)
def search(col, combos_by_year, store, track_never):
    for y, combos in combos_by_year.items():
        for dims in combos:
            # Defense is judged only on plays where that charting exists; offense on every snap.
            base = " and ".join(f"{d} is not null" for d in dims)
            pool = base if col == "def" else "true"
            tot = {r["tm"]: r["n"] for r in q(f"select {col} tm, count(*) n from s where season={y} and {col} is not null and {pool} group by 1")}; T_ = sum(tot.values())
            if len(tot) < 32: continue
            cols = ", ".join(dims)
            rows = q(f"select {col} tm, {cols}, count(*) n, avg(epa) e, avg(success) su from s where season={y} and {base} and {col} is not null group by {col}, {cols}")
            cells = defaultdict(dict)
            for r in rows: cells[tuple(r[d] for d in dims)][r["tm"]] = r
            for key, bt in cells.items():
                L = sum(r["n"] for r in bt.values())
                for tm in TEAMS:
                    n = bt.get(tm, {"n": 0})["n"]; N_ = tot[tm]; p0 = (L - n) / max(1, T_ - N_)
                    if p0 <= 0 or p0 >= 1: continue
                    p = n / N_; z = (p - p0) / math.sqrt(p0 * (1 - p0) / N_); v = dict(zip(dims, key))
                    if n >= 12 and p / p0 >= 1.2 and p - p0 >= 0.008 and z >= 2.2: store[tm][y].append({"v": v, "n": n, "p": p, "p0": p0, "z": z, "e": bt[tm]["e"], "su": bt[tm]["su"], "firm": bool(z >= 3.2)})
                    if track_never and y == 2026 and p0 * N_ >= 18 and p / p0 <= 0.55 and z <= -3.2 and len(dims) <= 2: never[tm].append({"label": label(v), "n": n, "exp": round(p0 * N_), "z": z})
search("team", COMBOS, sigs, True); search("def", DCOMBOS, dsigs, False)
def related(a, b): return all(b.get(k) == x for k, x in a.items()) or all(a.get(k) == x for k, x in b.items())
def overlap(a, b):
    ks = set(a) & set(b); return len(ks) >= 2 and sum(a[k] == b[k] for k in ks) >= 2 and all(a[k] == b[k] for k in ks)
def finish(tm, y, k, src=None, col="team"):
    pick_ = []
    for c in sorted((src or sigs)[tm][y], key=lambda c: -c["z"] * (1 + 0.08 * len(c["v"]))):
        if any(label(c["v"]) == label(d["v"]) or related(c["v"], d["v"]) or overlap(c["v"], d["v"]) for d in pick_): continue
        pick_.append(c)
        if len(pick_) == k: break
    out = []
    for c in pick_:
        wh = " and ".join(f"{d}='{x}'" for d, x in c["v"].items())
        ppl = q(f"select coalesce(rid, cid) id, count(*) n from s where season={y} and team='{tm}' and {wh} and coalesce(rid,cid) is not null group by 1 order by 2 desc limit 4") if col == "team" else []
        ex = q(f"select week, {'def' if col == 'team' else 'team'} def, qtr, down, togo, yl, yds, epa, txt, gid, pn from s where season={y} and {col}='{tm}' and {wh} and down is not null and upper(txt) not like '%PENALTY%' order by week desc, qtr desc limit 4")
        out.append({"label": label(c["v"]), "n": c["n"], "p": round(c["p"], 4), "lg": round(c["p0"], 4), "epa": rnd(c["e"], 2), "suc": rnd(c["su"], 2), "firm": c["firm"], "lib": libs(c["v"]), "kind": "coverage" if col == "def" else "run" if c["v"].get("lg_") or c["v"].get("ln") else "pass",
                    "who": [[NAME[r["id"]]["name"], r["n"]] for r in ppl if r["id"] in NAME and NAME[r["id"]]["team"] == tm][:3],
                    "ex": [[r["week"], r["def"], r["qtr"], r["down"], r["togo"], r["yl"], r["yds"], re.sub(r"^\(.*?\) ", "", r["txt"] or "")[:180], r["gid"], r["pn"]] for r in ex]})
    return out
USE = {}
for tm in TEAMS:
    USE[tm] = {"team": tm, "roles": roles_for(tm), "sig": finish(tm, 2026, 9), "sig25": finish(tm, 2025, 6), "dsig": finish(tm, 2026, 4, dsigs, "def"), "dsig25": finish(tm, 2025, 4, dsigs, "def"), "never": list({c["label"]: c for c in sorted(never[tm], key=lambda c: -c["z"])}.values())[::-1][:4], "sameCoach": records[tm].get(2025, {}).get("coach") == records[tm].get(2026, {}).get("coach")}
check(all(len(USE[t]["roles"]) >= 24 for t in TEAMS), f"roles per team, fewest {min(len(USE[t]['roles']) for t in TEAMS)}")
fewest = min(len(USE[t]["sig"]) + len(USE[t]["sig25"]) + len(USE[t]["dsig"]) + len(USE[t]["dsig25"]) for t in TEAMS)
check(fewest >= 5, f"team-specific calls per team, fewest {fewest}; firm offense calls in all {sum(c['firm'] for t in TEAMS for c in USE[t]['sig'])}")
on = {(r["team"], r["name"]) for r in roster}
check(all((t, w["name"]) in on for t in TEAMS for r in USE[t]["roles"] for w in r["who"]), "every role holder is on that roster")
for tm in TEAMS: W(f"ftn/{tm}-use.json", USE[tm])

leaders = {}
for src in (oid, did):
    for tm in TEAMS:
        for k, ys in src[tm].items():
            for y, v in ys.items(): leaders.setdefault(k, {}).setdefault(y, []).append([tm, v[0]])
for k in leaders:
    for y in leaders[k]: leaders[k][y].sort(key=lambda r: -r[1])
W("ftn/league.json", {"leaders": leaders, "fams": FAMS, "sits": SITS, "sheet": lgsheet, "offDefs": [[d[0], d[1], d[4]] for d in OFF], "defDefs": [[d[0], d[1], d[4]] for d in DEF], **lgl})
(TMP / "ftn/LICENSE.txt").write_text("Charting data: FTN Data via nflverse, CC-BY-SA 4.0. Files in this folder are shared under the same licence.\n")
sys.path.insert(0, str(ROOT / "pipeline"))
import hub
hub.write(db, q, get, W, TMP, check, F, fr, TEAMS, CUR, PREV, roster, games)
W("manifest.json", {"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "season": CUR, "week": maxweek, "coverageSeason": PREV})
size = sum(f.stat().st_size for f in TMP.rglob("*.json")); check(size < 34e6, f"total {size/1e6:.1f} MB raw")
check(all((TMP / f"team/{t}.json").stat().st_size > 20000 for t in TEAMS), "every team file has content")
OLD = OUT.with_name("data.old"); shutil.rmtree(OLD, ignore_errors=True)
if OUT.exists(): OUT.rename(OLD)
TMP.rename(OUT); shutil.rmtree(OLD, ignore_errors=True)
if "--keep-cache" not in sys.argv: shutil.rmtree(CACHE, ignore_errors=True)
print("done", json.loads((OUT / "manifest.json").read_text()))
