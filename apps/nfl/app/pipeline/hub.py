"""Games, box scores, replays, player and team stats, formations and injuries. Called by build.py before the swap.

Split by licence: anything from FTN charting goes to ftn/, everything else is nflverse-data (CC-BY-4.0).
"""
import math, re
from collections import defaultdict

COMPLETE, TD, INT, FUM, FD, PEN, TB, GOOD, SAFETY, TWO, BLOCK, RETTD = (1 << i for i in range(12))
FTN_COLS = ["loc", "backs", "box", "rushers", "blitz", "motion", "pa", "rpo", "screen", "nohuddle", "trick", "sneak", "drop", "contested", "throwaway"]

def num(v, k=3):
    if v is None or (isinstance(v, float) and math.isnan(v)): return None
    r = round(float(v), k)
    return int(r) if r == int(r) else r
clean = lambda s: re.sub(r"^\(:?\d*:?\d+\)\s*", "", s or "").strip()

# id, label, group, format, 1 if more is better / -1 if less is better / 0 neither
TEAMCOLS = [
    ("ppg", "Points per game", "Offense", "n1", 1), ("ypg", "Yards per game", "Offense", "n1", 1), ("ypp", "Yards per play", "Offense", "n2", 1),
    ("pyg", "Net passing yards per game", "Offense", "n1", 1), ("ryg", "Rushing yards per game", "Offense", "n1", 1), ("cmp", "Completion rate", "Offense", "pct", 1), ("ypa", "Yards per pass attempt", "Offense", "n2", 1), ("ypc", "Yards per carry", "Offense", "n2", 1),
    ("td3", "Third downs converted", "Offense", "pct", 1), ("rz", "Red-zone touchdowns", "Offense", "pct", 1), ("epa", "Expected points per play", "Offense", "s2", 1), ("suc", "Successful plays", "Offense", "pct", 1), ("skd", "Sacks taken per game", "Offense", "n1", -1), ("gv", "Giveaways", "Offense", "n0", -1), ("x20", "Plays of 20 yards or more", "Offense", "n0", 1),
    ("oppg", "Points allowed per game", "Defense", "n1", -1), ("oypg", "Yards allowed per game", "Defense", "n1", -1), ("oypp", "Yards allowed per play", "Defense", "n2", -1),
    ("opyg", "Net passing yards allowed per game", "Defense", "n1", -1), ("oryg", "Rushing yards allowed per game", "Defense", "n1", -1), ("ocmp", "Completion rate allowed", "Defense", "pct", -1), ("oypa", "Yards allowed per attempt", "Defense", "n2", -1), ("oypc", "Yards allowed per carry", "Defense", "n2", -1),
    ("otd3", "Third downs allowed", "Defense", "pct", -1), ("orz", "Red-zone touchdowns allowed", "Defense", "pct", -1), ("oepa", "Expected points allowed per play", "Defense", "s2", -1), ("osuc", "Successful plays allowed", "Defense", "pct", -1), ("sk", "Sacks per game", "Defense", "n1", 1), ("ta", "Takeaways", "Defense", "n0", 1), ("o20", "20-yard plays allowed", "Defense", "n0", -1),
    ("tom", "Turnover margin", "Other", "s0", 1), ("diff", "Point margin per game", "Other", "s1", 1), ("pen", "Penalties per game", "Other", "n1", -1), ("peny", "Penalty yards per game", "Other", "n1", -1), ("fg", "Field goals made", "Other", "pct", 1), ("top", "Minutes of possession per game", "Other", "n1", 0),
]

def write(db, q, get, W, TMP, check, F, fr, TEAMS, CUR, PREV, roster, games):
    P = f"read_parquet({get(f'pbp/play_by_play_{CUR}.parquet')})"
    FT = f"read_parquet({get(f'ftn_charting/ftn_charting_{CUR}.parquet')})"
    SP = f"read_parquet({get(f'stats_player/stats_player_week_{CUR}.parquet')})"
    ST = f"read_parquet({get(f'stats_team/stats_team_week_{CUR}.parquet')})"
    SCH = f"read_parquet({get('schedules/games.parquet')})"
    for d in ("game", "ftn/game", "logs"): (TMP / d).mkdir(parents=True, exist_ok=True)

    # ---------- games ----------
    sched = q(f"""select game_id id, week::int w, game_type gt, gameday::varchar d, gametime tm, {F('away_team')} a, {F('home_team')} h, away_score::int ascore, home_score::int hs, stadium st, roof, surface surf, temp::int temp, wind::int wind,
      div_game::int div, overtime::int ot, away_qb_name aq, home_qb_name hq, away_coach ac, home_coach hc, referee ref, location loc from {SCH} where season={CUR} order by gameday, gametime, game_id""")
    for g in sched: g["as"] = g.pop("ascore")
    # A final can be posted hours before its plays and stats. Such a game keeps its score and waits for the rest.
    have = {r["game_id"] for r in q(f"select distinct game_id from {P} where play_type_nfl='END_GAME'")} & {r["game_id"] for r in q(f"select game_id from {ST} group by 1 having count(*)=2")} & {r["game_id"] for r in q(f"select distinct game_id from {SP}")}
    for g in sched: g["pl"] = 1 if g["hs"] is not None and g["id"] in have else 0
    W("games.json", sched)
    posted = [g for g in sched if g["hs"] is not None]
    final = {g["id"]: g for g in sched if g["pl"]}
    check(len(posted) - len(final) <= 20, f"plays for {len(final)} of {len(posted)} finished games; waiting on {[g['id'] for g in posted if not g['pl']][:4]}")

    # ---------- per game ----------
    jersey = {r["id"]: (r["num"], r["pos"]) for r in roster}
    cols = """game_id, play_id::int pid, order_sequence os, fixed_drive::int drv, qtr::int qtr, time clock, game_seconds_remaining gsr, down::int down, ydstogo::int togo, yardline_100::int yl, play_type pt, play_type_nfl ptn, pass::int pass, rush::int rush, sack::int sack, qb_scramble::int scr, two_point_attempt::int two,
      yards_gained::int yds, "desc" txt, complete_pass::int cmp, touchdown::int td, interception::int ic, fumble_lost::int fl, first_down::int fd, penalty::int pen, touchback::int tb, safety::int sf, air_yards::int ay, pass_location pl, run_location rl, run_gap rg, yards_after_catch::int yac,
      third_down_converted::int c3, third_down_failed::int f3, fourth_down_converted::int c4, fourth_down_failed::int f4, kick_distance::int kd, return_yards::int ry, field_goal_result fgr, extra_point_result xpr, two_point_conv_result tpr, punt_blocked::int pb, epa, success, home_wp_post hwp, home_wp, total_home_score::int ths, total_away_score::int tas,
      passer_player_id pas, passer_player_name pasn, receiver_player_id rec, receiver_player_name recn, rusher_player_id rus, rusher_player_name rusn, coalesce(kicker_player_id, punter_player_id) kic, coalesce(kicker_player_name, punter_player_name) kicn,
      coalesce(punt_returner_player_id, kickoff_returner_player_id) ret, coalesce(punt_returner_player_name, kickoff_returner_player_name) retn, fixed_drive_result dres, drive_play_count::int dpc, drive_time_of_possession dtop, drive_inside20::int d20, drive_game_clock_start dclk, drive_quarter_start::int dq"""
    ftn = {(r["g"], r["p"]): r for r in q(f"""select nflverse_game_id g, nflverse_play_id::int p, qb_location loc, n_offense_backfield::int backs, n_defense_box::int box, n_pass_rushers::int rushers, n_blitzers::int blitz, is_motion::int motion, is_play_action::int pa, is_rpo::int rpo, is_screen_pass::int screen,
      is_no_huddle::int nohuddle, is_trick_play::int trick, is_qb_sneak::int sneak, is_drop::int drop, is_contested_ball::int contested, is_throw_away::int throwaway from {FT}""")}
    tw = {(r["game_id"], fr(r["team"])): r for r in q(f"select * from {ST}") if r["game_id"] in final}
    pw = defaultdict(list)
    for r in q(f"select * from {SP}"):
        r["team"] = fr(r["team"])
        if r["game_id"] in final: pw[r["game_id"]].append(r)
    secs = lambda s: sum(int(x) * m for x, m in zip(s.split(":"), (60, 1))) if s and ":" in s else 0
    total_plays, bad_yards, tot = 0, [], defaultdict(lambda: defaultdict(float))
    for gid, g in final.items():
        rows = q(f"select {cols}, {F('posteam')} pos, {F('td_team')} tdt, {F('return_team')} rtm from {P} where game_id='{gid}' order by play_id")
        # play_id is not game order: a timeout before a kick can carry a higher id than the kick.
        rows.sort(key=lambda r: (r["os"] if r["os"] is not None else r["pid"]))
        people, plays, drives, wp, fx = {}, [], {}, [], {}
        def ref(i, n, txt):
            if not i: return None
            if i not in people:
                m = re.search(r"(\d+)-" + re.escape(n or "?"), txt or "")
                people[i] = [int(m.group(1)) if m else (jersey.get(i) or (None,))[0], n, (jersey.get(i) or (None, ""))[1] or ""]
            elif people[i][0] is None:
                m = re.search(r"(\d+)-" + re.escape(n or "?"), txt or "")
                if m: people[i][0] = int(m.group(1))
            return i
        qs = {"a": {}, "h": {}}
        for r in rows:
            t, txt = r["ptn"], r["txt"] or ""
            if t in ("GAME_START", "COMMENT") or (t == "TIMEOUT" and "Timeout #" not in txt and "Two-Minute" not in txt): continue
            kind = ("note" if r["pt"] is None or t in ("TIMEOUT", "END_QUARTER", "END_GAME") else "dead" if r["pt"] == "no_play" else "xp" if r["pt"] == "extra_point" else "fg" if r["pt"] == "field_goal" else "kneel" if r["pt"] == "qb_kneel" else "spike" if r["pt"] == "qb_spike"
                    else r["pt"] if r["pt"] in ("punt", "kickoff") else "sack" if r["sack"] else "scramble" if r["scr"] else "pass" if r["pt"] == "pass" else "run")
            for k, s in (("a", r["tas"]), ("h", r["ths"])):
                if r["qtr"]: qs[k][r["qtr"]] = s
            if kind == "note" and t == "END_GAME": continue
            ret_td = bool(r["td"] and r["tdt"] and r["pos"] and r["tdt"] != r["pos"])
            fl = ((COMPLETE if r["cmp"] else 0) | (TD if r["td"] else 0) | (INT if r["ic"] else 0) | (FUM if r["fl"] else 0) | (FD if r["fd"] and kind not in ("kickoff", "punt") else 0) | (PEN if r["pen"] else 0) | (TB if r["tb"] else 0)
                  | (GOOD if r["fgr"] == "made" or r["xpr"] == "good" or r["tpr"] == "success" else 0) | (SAFETY if r["sf"] else 0) | (TWO if r["two"] else 0) | (BLOCK if r["pb"] or r["fgr"] == "blocked" or r["xpr"] == "blocked" else 0) | (RETTD if ret_td else 0))
            side = r["pl"] if kind == "pass" else r["rl"] if kind in ("run", "scramble") else None
            el = None
            if r["gsr"] is not None and r["qtr"]: el = 3600 - r["gsr"] if r["qtr"] <= 4 else 3600 + 600 - r["gsr"]
            who = [ref(r["pas"], r["pasn"], txt), ref(r["rec"], r["recn"], txt), ref(r["rus"], r["rusn"], txt), ref(r["kic"], r["kicn"], txt), ref(r["ret"], r["retn"], txt)]
            plays.append([r["pid"], r["drv"] or 0, r["qtr"], r["clock"], r["pos"], r["down"], r["togo"], r["yl"], kind, r["yds"], clean(txt), fl, r["ay"], side, r["rg"], r["yac"], r["kd"], r["ry"], *who, num(r["epa"], 2), num(r["hwp"] if r["hwp"] is not None else r["home_wp"]), r["tas"], r["ths"]])
            if el is not None and r["hwp"] is not None: wp.append([int(el), num(r["hwp"]), r["pid"]])
            if r["pos"] and r["drv"] and kind not in ("note",):
                d = drives.setdefault(r["drv"], {"t": r["pos"], "q": r["dq"] or r["qtr"], "c": r["dclk"] or r["clock"], "n": r["dpc"] or 0, "top": r["dtop"], "res": r["dres"], "yl": None, "y": 0, "p0": r["tas"] + r["ths"]})
                if d["yl"] is None and kind in ("run", "pass", "sack", "scramble", "kneel", "spike", "dead", "punt", "fg") and r["yl"] is not None: d["yl"] = r["yl"]
                if kind in ("run", "pass", "sack", "scramble", "kneel", "spike") and not r["two"]: d["y"] += r["yds"] or 0
            c = ftn.get((gid, r["pid"]))
            if c and kind in ("run", "pass", "sack", "scramble", "dead", "spike", "kneel"):
                fx[r["pid"]] = [c["loc"] if c["loc"] in ("U", "S", "P") else None, c["backs"] if c["backs"] is not None and c["backs"] <= 4 else None, c["box"] if c["box"] and 2 <= c["box"] <= 11 else None, c["rushers"] if c["rushers"] and c["rushers"] <= 10 else None, c["blitz"], *[1 if c[k] else 0 for k in FTN_COLS[5:]]]
        total_plays += sum(1 for p in plays if p[8] in ("run", "pass", "sack", "scramble"))
        check_final = (max(qs["a"].values()), max(qs["h"].values()))
        if check_final != (g["as"], g["hs"]): bad_yards.append((gid, check_final, g["as"], g["hs"]))
        # A quarter with no plays keeps the running score.
        nq = max(qs["h"]); line = []
        for k in ("a", "h"):
            prev, out = 0, []
            for i in range(1, nq + 1):
                cur = qs[k].get(i, prev); out.append(cur - prev); prev = cur
            line.append(out)
        box = {}
        for tm, opp in ((g["a"], g["h"]), (g["h"], g["a"])):
            R = [r for r in rows if r["pos"] == tm]; s = tw[(gid, tm)]
            live = [r for r in R if r["pt"] in ("pass", "run", "qb_kneel", "qb_spike") and not r["two"]]
            rz = {}; tops = {}
            for r in R:
                if r["drv"] and r["d20"]: rz[r["drv"]] = r["dres"]
                if r["drv"] and r["dtop"]: tops[r["drv"]] = secs(r["dtop"])
            real = [r for r in rows if r["pos"] == tm and (r["pass"] == 1 or r["rush"] == 1) and r["epa"] is not None and r["pt"] in ("pass", "run")]
            b = {"pts": g["as"] if tm == g["a"] else g["hs"], "plays": len(live), "yds": s["passing_yards"] + (s["sack_yards_lost"] or 0) + s["rushing_yards"], "cmp": s["completions"], "att": s["attempts"], "pyd": s["passing_yards"] + (s["sack_yards_lost"] or 0), "ptd": s["passing_tds"], "sk": s["sacks_suffered"], "sky": -(s["sack_yards_lost"] or 0),
                 "car": s["carries"], "ryd": s["rushing_yards"], "rtd": s["rushing_tds"], "fd": s["passing_first_downs"] + s["rushing_first_downs"], "t3": [sum(r["c3"] or 0 for r in R), sum((r["c3"] or 0) + (r["f3"] or 0) for r in R)], "t4": [sum(r["c4"] or 0 for r in R), sum((r["c4"] or 0) + (r["f4"] or 0) for r in R)], "rz": [sum(1 for v in rz.values() if v == "Touchdown"), len(rz)],
                 "ic": s["passing_interceptions"], "fl": s["fumbles_lost_total"], "pen": s["penalties"], "peny": s["penalty_yards"], "top": sum(tops.values()), "epa": num(sum(r["epa"] for r in real) / max(1, len(real)), 3), "suc": num(sum(1 for r in real if r["success"]) / max(1, len(real)), 3), "x20": sum(1 for r in live if (r["yds"] or 0) >= 20)}
            box[tm] = b
            T = tot[tm]; O = tot[opp]
            T["g"] += 1
            for k in ("pts", "plays", "yds", "cmp", "att", "pyd", "sk", "car", "ryd", "pen", "peny", "top", "x20"): T[k] += b[k] or 0; O["o_" + k] += b[k] or 0
            for k in ("t3", "rz"):
                for i, x in enumerate(("m", "a")): T[k + x] += b[k][i]; O["o_" + k + x] += b[k][i]
            T["gv"] += b["ic"] + b["fl"]; O["o_gv"] += b["ic"] + b["fl"]
            T["epas"] += sum(r["epa"] for r in real); T["epan"] += len(real); T["sucs"] += sum(1 for r in real if r["success"])
            O["o_epas"] += sum(r["epa"] for r in real); O["o_epan"] += len(real); O["o_sucs"] += sum(1 for r in real if r["success"])
            T["fgm"] += s["fg_made"] or 0; T["fga"] += s["fg_att"] or 0
            T["pyat"] += s["passing_yards"]; O["o_pyat"] += s["passing_yards"]
        pl = {}
        for tm in (g["a"], g["h"]):
            L = [r for r in pw[gid] if r["team"] == tm]; S = lambda k, f, key: [f(r) for r in sorted((r for r in L if r[k]), key=key)]
            nm = lambda r: [r["player_id"], r["player_display_name"]]
            pl[tm] = {
                "pass": S("attempts", lambda r: [*nm(r), r["completions"], r["attempts"], r["passing_yards"], r["passing_tds"], r["passing_interceptions"], r["sacks_suffered"], num(r["passing_epa"], 1)], lambda r: -r["attempts"]),
                "rush": S("carries", lambda r: [*nm(r), r["carries"], r["rushing_yards"], r["rushing_tds"], num(r["rushing_epa"], 1)], lambda r: -r["rushing_yards"]),
                "rec": S("targets", lambda r: [*nm(r), r["targets"], r["receptions"], r["receiving_yards"], r["receiving_tds"], num(r["receiving_epa"], 1)], lambda r: -r["receiving_yards"]),
                "def": [x for x in sorted(([*nm(r), (r["def_tackles_solo"] or 0) + (r["def_tackles_with_assist"] or 0) + (r["def_tackle_assists"] or 0), (r["def_tackles_solo"] or 0) + (r["def_tackles_with_assist"] or 0), r["def_sacks"] or 0, r["def_tackles_for_loss"] or 0, r["def_qb_hits"] or 0, r["def_interceptions"] or 0, r["def_pass_defended"] or 0] for r in L), key=lambda x: (-x[2], -x[4])) if any(x[2:])],
                "kick": S("fg_att", lambda r: [*nm(r), r["fg_made"], r["fg_att"], r["fg_long"] or 0, r["pat_made"] or 0, r["pat_att"] or 0], lambda r: -r["fg_att"]) or S("pat_att", lambda r: [*nm(r), 0, 0, 0, r["pat_made"], r["pat_att"]], lambda r: -r["pat_att"]),
            }
        W(f"game/{gid}.json", {"id": gid, "line": line, "box": box, "players": pl, "people": people, "wp": wp, "plays": plays,
          "drives": [[k, d["t"], d["q"], d["c"], d["yl"], d["n"], d["y"], d["top"], d["res"]] for k, d in sorted(drives.items())]})
        W(f"ftn/game/{gid}.json", fx)
    check(not bad_yards, f"replayed score equals the official final in {len(final)} of {len(final)} games" if not bad_yards else f"score mismatch {bad_yards[:3]}")
    check(total_plays > 18000 * len(final) / 179, f"{total_plays} runs, passes, sacks and scrambles to replay")
    canon = tot["CHI"]
    check(canon["g"] == sum(1 for g in final.values() if "CHI" in (g["a"], g["h"])), "Bears game count")

    # ---------- team stats ----------
    val = {}
    for tm in TEAMS:
        T = tot[tm]; g = T["g"]; d = lambda a, b: a / b if b else None
        val[tm] = {"ppg": T["pts"] / g, "ypg": T["yds"] / g, "ypp": d(T["yds"], T["plays"]), "pyg": T["pyd"] / g, "ryg": T["ryd"] / g, "cmp": d(T["cmp"], T["att"]), "ypa": d(T["pyat"], T["att"]), "ypc": d(T["ryd"], T["car"]), "td3": d(T["t3m"], T["t3a"]), "rz": d(T["rzm"], T["rza"]), "epa": d(T["epas"], T["epan"]), "suc": d(T["sucs"], T["epan"]), "skd": T["sk"] / g, "gv": T["gv"], "x20": T["x20"],
            "oppg": T["o_pts"] / g, "oypg": T["o_yds"] / g, "oypp": d(T["o_yds"], T["o_plays"]), "opyg": T["o_pyd"] / g, "oryg": T["o_ryd"] / g, "ocmp": d(T["o_cmp"], T["o_att"]), "oypa": d(T["o_pyat"], T["o_att"]), "oypc": d(T["o_ryd"], T["o_car"]), "otd3": d(T["o_t3m"], T["o_t3a"]), "orz": d(T["o_rzm"], T["o_rza"]), "oepa": d(T["o_epas"], T["o_epan"]), "osuc": d(T["o_sucs"], T["o_epan"]), "sk": T["o_sk"] / g, "ta": T["o_gv"], "o20": T["o_x20"],
            "tom": T["o_gv"] - T["gv"], "diff": (T["pts"] - T["o_pts"]) / g, "pen": T["pen"] / g, "peny": T["peny"] / g, "fg": d(T["fgm"], T["fga"]), "top": T["top"] / g / 60}
    out = {t: {} for t in TEAMS}
    for k, *_rest, dr in TEAMCOLS:
        order = sorted((t for t in TEAMS if val[t][k] is not None), key=lambda t: -val[t][k] if dr >= 0 else val[t][k])
        for t in order:
            # Ties share the better rank.
            out[t][k] = [num(val[t][k], 4), 1 + next(i for i, x in enumerate(order) if val[x][k] == val[t][k])]
    check(all(len(out[t]) == len(TEAMCOLS) for t in TEAMS), f"{len(TEAMCOLS)} team stats for all 32")
    W("teamstats.json", {"cols": TEAMCOLS, "rows": out, "games": {t: int(tot[t]["g"]) for t in TEAMS}})

    # ---------- players ----------
    info = {r["id"]: r for r in roster}
    SUM = {"cmp": "completions", "att": "attempts", "pyd": "passing_yards", "ptd": "passing_tds", "int": "passing_interceptions", "sk": "sacks_suffered", "pepa": "passing_epa", "car": "carries", "ryd": "rushing_yards", "rtd": "rushing_tds", "repa": "rushing_epa", "rfd": "rushing_first_downs", "r20": "rushing_20",
           "tgt": "targets", "rec": "receptions", "cyd": "receiving_yards", "ctd": "receiving_tds", "cepa": "receiving_epa", "cfd": "receiving_first_downs", "air": "receiving_air_yards", "yac": "receiving_yards_after_catch", "c20": "receiving_20", "fum": "fumbles_lost_total",
           "solo": "def_tackles_solo", "wa": "def_tackles_with_assist", "ast": "def_tackle_assists", "tfl": "def_tackles_for_loss", "ff": "def_fumbles_forced", "dsk": "def_sacks", "hit": "def_qb_hits", "dint": "def_interceptions", "pd": "def_pass_defended", "dtd": "def_tds", "fgm": "fg_made", "fga": "fg_att", "xpm": "pat_made", "xpa": "pat_att", "pta": "pt_att", "pty": "pt_yards"}
    season = {}
    for gid, L in pw.items():
        for r in L:
            s = season.setdefault(r["player_id"], {"id": r["player_id"], "name": r["player_display_name"], "pos": r["position"] or "", "team": r["team"], "w": 0, "gp": 0, "cp": 0.0, "cpn": 0, "fgl": 0, "log": [], "_t": defaultdict(float)})
            s["gp"] += 1
            if r["week"] >= s["w"]: s["w"], s["team"] = r["week"], r["team"]
            for k, c in SUM.items(): s["_t"][k] += r[c] or 0
            s["fgl"] = max(s["fgl"], r["fg_long"] or 0)
            if r["passing_cpoe"] is not None and r["attempts"]: s["cp"] += r["passing_cpoe"] * r["attempts"]; s["cpn"] += r["attempts"]
            st = {k: num(r[c], 1) for k, c in SUM.items() if r[c]}
            st["tk"] = (r["def_tackles_solo"] or 0) + (r["def_tackles_with_assist"] or 0) + (r["def_tackle_assists"] or 0)
            for k in ("solo", "wa", "ast"): st.pop(k, None)
            if not st["tk"]: st.pop("tk")
            s["log"].append([gid, int(r["week"]), r["team"], fr(r["opponent_team"]), st])
    ngs = defaultdict(dict)
    for f, m in (("passing", {"ttt": "avg_time_to_throw", "iay": "avg_intended_air_yards", "agg": "aggressiveness"}), ("receiving", {"sep": "avg_separation", "cush": "avg_cushion", "yacx": "avg_yac_above_expectation"}), ("rushing", {"ryoe": "rush_yards_over_expected_per_att", "box8": "percent_attempts_gte_eight_defenders", "los": "avg_time_to_los"})):
        for r in q(f"select * from read_parquet({get(f'nextgen_stats/ngs_{f}.parquet')}) where season={CUR} and season_type='REG' and week=0"):
            for k, c in m.items(): ngs[r["player_gsis_id"]][k] = num(r[c], 2)
    KEYS = ["cmp", "att", "pyd", "ptd", "int", "sk", "pepa", "car", "ryd", "rtd", "repa", "rfd", "r20", "tgt", "rec", "cyd", "ctd", "cepa", "cfd", "air", "yac", "c20", "fum", "tk", "solo", "tfl", "ff", "dsk", "hit", "dint", "pd", "dtd", "fgm", "fga", "xpm", "xpa", "pta", "pty"]
    EXTRA = ["cpoe", "fgl", "ttt", "iay", "agg", "sep", "cush", "yacx", "ryoe", "box8", "los"]
    rows_ = []
    for i, s in season.items():
        t = s["_t"]; t["tk"] = t["solo"] + t["wa"] + t["ast"]; t["solo"] += t["wa"]
        if not any(t[k] for k in KEYS): continue
        ro = info.get(i); team = ro["team"] if ro else s["team"]
        n = ngs.get(i, {})
        rows_.append([i, s["name"], team, (ro or {}).get("pos") or s["pos"], (ro or {}).get("num"), s["gp"], *[num(t[k], 1) for k in KEYS], num(s["cp"] / s["cpn"], 1) if s["cpn"] else None, s["fgl"] or None, *[n.get(k) for k in EXTRA[2:]]])
    rows_.sort(key=lambda r: r[1])
    check(len(rows_) > 1200, f"{len(rows_)} players with a stat")
    W("stats.json", {"cols": ["id", "name", "team", "pos", "n", "gp", *KEYS, *EXTRA], "rows": rows_})
    # Totals must agree with the box scores: the Bears' passing yards counted both ways.
    for tm in ("CHI", "KC"):
        a = sum(r["passing_yards"] for L in pw.values() for r in L if r["team"] == tm and r["passing_yards"]); b = sum(r["passing_yards"] for (g_, t_), r in tw.items() if t_ == tm)
        check(abs(a - b) <= 2, f"{tm} passing yards from players {a} and from teams {b}")

    # Field maps and best plays per player.
    grid = lambda: [[[0, 0, 0, 0] for _ in range(3)] for _ in range(4)]
    maps = defaultdict(dict)
    SIDE = {"left": 0, "middle": 1, "right": 2}
    for col, key in (("pid", "thr"), ("rid", "tgt")):
        for r in q(f"select {col} id, case when ay<0 then 0 when ay<10 then 1 when ay<20 then 2 else 3 end d, pl, count(*) n, sum(cmp) c, sum(case when cmp=1 then yds else 0 end) y, sum(case when cmp=1 then td else 0 end) td from t where season={CUR} and pass=1 and ay is not null and pl is not null and {col} is not null and txt not like '%No Play%' group by 1,2,3"):
            maps[r["id"]].setdefault(key, grid())[r["d"]][SIDE[r["pl"]]] = [r["n"], int(r["c"] or 0), int(r["y"] or 0), int(r["td"] or 0)]
    LN = {("left", "end"): 0, ("left", "tackle"): 1, ("left", "guard"): 2, ("middle", None): 3, ("right", "guard"): 4, ("right", "tackle"): 5, ("right", "end"): 6}
    for r in q(f"select cid id, rl, case when rl='middle' then null else rg end rg, count(*) n, sum(yds) y, sum(td) td from t where season={CUR} and rush=1 and rl is not null and cid is not null and txt not like '%No Play%' group by 1,2,3"):
        k = LN.get((r["rl"], r["rg"]))
        if k is not None: maps[r["id"]].setdefault("run", [[0, 0, 0] for _ in range(7)])[k] = [r["n"], int(r["y"] or 0), int(r["td"] or 0)]
    best = defaultdict(list)
    for r in q(f"""select * from (select id, row_number() over (partition by id order by epa desc) k, gid, pn, week, def, yds, txt from (
        select coalesce(rid, cid) id, gid, pn, week, def, yds, epa, txt from t where season={CUR} and (cmp=1 or rush=1) and epa>0 and txt not like '%No Play%'
        union all select pid id, gid, pn, week, def, yds, epa, txt from t where season={CUR} and cmp=1 and epa>0 and txt not like '%No Play%') where id is not null) where k<=8 order by id, k"""):
        best[r["id"]].append([r["gid"], r["pn"], r["week"], r["def"], r["yds"], clean(r["txt"])[:170]])
    team_of = {r[0]: r[2] for r in rows_}
    logs = defaultdict(dict)
    for i, s in season.items():
        if i in team_of: logs[team_of[i]][i] = {"log": sorted(s["log"], key=lambda x: x[1]), "map": maps.get(i, {}), "best": best.get(i, [])}
    for tm in TEAMS: W(f"logs/{tm}.json", logs[tm])
    strays = set(team_of.values()) - set(TEAMS)
    check(not strays, f"every player maps to a team {strays or ''}")

    # ---------- formations ----------
    db.execute(f"""create or replace table fm as select t.*, f.n_offense_backfield::int nb from t left join (select nflverse_game_id g, nflverse_play_id::int p, n_offense_backfield from {FT}) f on t.gid=f.g and t.pn=f.p
      where t.season={CUR} and t.loc in ('U','S','P') and t.txt not like '%No Play%'""")
    agg = "count(*) n, avg(pass) pr, avg(yds) y, avg(success) su, avg(epa) e, avg(case when mot then 1.0 else 0 end) mo, avg(case when pass=1 then case when pa then 1.0 else 0 end end) pa"
    lgn = q("select count(*) n from fm")[0]["n"]
    lgf = {(r["loc"], r["nb"]): r for r in q(f"select loc, nb, {agg} from fm where nb between 0 and 4 group by 1,2")}
    sits = [("1st", "First down", "down=1 and yl>20"), ("2l", "2nd and 7 or more", "down=2 and togo>=7 and yl>20"), ("2s", "2nd and 1 to 3", "down=2 and togo<=3 and yl>20"), ("3s", "3rd and 1 to 3", "down=3 and togo<=3 and yl>20"), ("3l", "3rd and 7 or more", "down=3 and togo>=7 and yl>20"), ("red", "Red zone", "yl<=20")]
    share = lambda wh: (lambda r: [r["n"], num(r["u"]), num(r["s"]), num(r["p"])])(q(f"select count(*) n, avg((loc='U')::int) u, avg((loc='S')::int) s, avg((loc='P')::int) p from fm where {wh}")[0])
    lgs = {k: share(w) for k, _, w in sits}
    lgpg = {r["pg"]: r for r in q(f"select pg, count(*) n from t where season={PREV} and pg is not null group by 1")}; lgpgn = sum(r["n"] for r in lgpg.values())
    lgbox = {r["b"]: r for r in q("select case when box<=5 then 5 when box>=8 then 8 else box::int end b, count(*) n, avg(yds) y, avg(success) su from fm where box>=2 group by 1")}; lgboxn = sum(r["n"] for r in lgbox.values())
    lgr = {r["b"]: r for r in q("select case when rsh<=3 then 3 when rsh>=6 then 6 else rsh::int end b, count(*) n, avg(epa) e, avg(success) su from fm where pass=1 and rsh>=1 group by 1")}; lgrn = sum(r["n"] for r in lgr.values())
    few = 99
    for tm in TEAMS:
        n = q(f"select count(*) n from fm where team='{tm}'")[0]["n"]
        forms, ex = [], {}
        for r in q(f"select loc, nb, {agg} from fm where team='{tm}' and nb between 0 and 4 group by 1,2 having count(*)>=8 order by 3 desc"):
            lg = lgf[(r["loc"], r["nb"])]; k = f"{r['loc']}{r['nb']}"
            forms.append([r["loc"], r["nb"], r["n"], num(r["n"] / n), num(lg["n"] / lgn), num(r["pr"]), num(lg["pr"]), num(r["y"], 2), num(lg["y"], 2), num(r["su"]), num(lg["su"]), num(r["e"]), num(r["mo"]), num(r["pa"])])
            ex[k] = [[x["gid"], x["pn"], x["week"], x["def"], x["down"], x["togo"], x["yl"], x["yds"], clean(x["txt"])[:170]] for x in q(f"select * from fm where team='{tm}' and loc='{r['loc']}' and nb={r['nb']} and down is not null and upper(txt) not like '%PENALTY%' order by epa desc nulls last limit 5")]
        ppl = {}
        for r in q(f"select loc || nb k, coalesce(rid, cid) id, count(*) n from fm where team='{tm}' and nb between 0 and 4 and coalesce(rid, cid) is not null group by 1,2 order by 3 desc"):
            if r["id"] in info and len(ppl.setdefault(r["k"], [])) < 4: ppl[r["k"]].append([r["id"], info[r["id"]]["name"], r["n"]])
        few = min(few, len(forms))
        pn = q(f"select count(*) n from t where season={PREV} and team='{tm}' and pg is not null")[0]["n"]
        pers = [[r["pg"], r["n"], num(r["n"] / pn), num(lgpg[r["pg"]]["n"] / lgpgn), num(r["pr"]), num(r["y"], 2), num(r["su"])] for r in q(f"select pg, count(*) n, avg(pass) pr, avg(yds) y, avg(success) su from t where season={PREV} and team='{tm}' and pg is not null group by 1 having count(*)>=12 order by 2 desc")]
        bn = q(f"select count(*) n from fm where def='{tm}' and box>=2")[0]["n"]; rn = q(f"select count(*) n from fm where def='{tm}' and pass=1 and rsh>=1")[0]["n"]
        W(f"ftn/{tm}-form.json", {"team": tm, "n": n, "forms": forms, "ex": {k: v for k, v in ex.items()}, "who": {k: ppl.get(k, []) for k in ex},
          "sit": [[k, l, share(f"team='{tm}' and {w}"), lgs[k]] for k, l, w in sits], "pers": pers,
          "box": [[r["b"], r["n"], num(r["n"] / bn), num(lgbox[r["b"]]["n"] / lgboxn), num(r["y"], 2), num(r["su"])] for r in q(f"select case when box<=5 then 5 when box>=8 then 8 else box::int end b, count(*) n, avg(yds) y, avg(success) su from fm where def='{tm}' and box>=2 group by 1 order by 1")],
          "rush": [[r["b"], r["n"], num(r["n"] / rn), num(lgr[r["b"]]["n"] / lgrn), num(r["e"]), num(r["su"])] for r in q(f"select case when rsh<=3 then 3 when rsh>=6 then 6 else rsh::int end b, count(*) n, avg(epa) e, avg(success) su from fm where def='{tm}' and pass=1 and rsh>=1 group by 1 order by 1")]})
    check(few >= 4, f"formations per team, fewest {few}")

    # ---------- injuries ----------
    inj = q(f"""select {F('team')} team, week::int w, gsis_id id, full_name name, position pos, coalesce(report_primary_injury, practice_primary_injury) inj, report_status st, practice_status pr from read_parquet({get(f'injuries/injuries_{CUR}.parquet')})
      where season_type='REG' qualify week=max(week) over (partition by team) order by team, case report_status when 'Out' then 0 when 'Doubtful' then 1 when 'Questionable' then 2 else 3 end, full_name""")
    W("injuries.json", [[r["team"], r["w"], r["id"], r["name"], r["pos"], r["inj"], r["st"], r["pr"]] for r in inj if r["st"] or (r["pr"] and "Full" not in r["pr"])])
