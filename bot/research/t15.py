"""T15 (docs/parlay-advisor.md): is the market beatable in mid-major games? Train 2025-26, test 2026-27 to date.
Run after situational.mjs with the prior-season argument for both seasons: python3 bot/research/t15.py
Adds the verdicts to scripts/lib/situational-model.json."""
import gzip, json, os
import numpy as np

R = os.path.expanduser("~/.hoops-bot/research")
load = lambda s: json.loads(gzip.open(f"{R}/season-{s}/situational.json.gz").read())["rows"]
TR, TE = load("2025-11-03"), load("2026-11-01")
POWER = {"ACC", "Big Ten", "Big 12", "Big East", "SEC"}
clip = lambda p: np.clip(p, .005, .995)
L = lambda p: np.log(clip(p) / (1 - clip(p)))
sig = lambda z: 1 / (1 + np.exp(-z))
nll = lambda p, y: -(y * np.log(clip(p)) + (1 - y) * np.log(1 - clip(p)))
RATE, HALF = .05, .01
def allin(mid): p = np.minimum(.999, mid + HALF); return p + RATE * p * (1 - p)

def dayboot(v, days, n=4000, seed=1):
    v, days = np.asarray(v, float), np.asarray(days)
    u, inv = np.unique(days, return_inverse=True); s = np.bincount(inv, v); c = np.bincount(inv)
    rng = np.random.default_rng(seed); ix = rng.integers(0, len(u), (n, len(u)))
    m = s[ix].sum(1) / c[ix].sum(1)
    return v.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)
def ridge(x, y, off, lam):
    b = 0.
    for _ in range(100):
        p = sig(off + x * b); g = (x * (p - y)).sum() + lam * b; h = (x * x * p * (1 - p)).sum() + lam
        s = g / h; b -= s
        if abs(s) < 1e-10: break
    return b
def folds(days):
    m = np.array([d[:7] for d in days]); u = sorted(set(m))
    for k in range(1, len(u)):
        a, v = np.isin(m, u[:k]), m == u[k]
        if v.sum() > 20: yield a, v

kind = lambda r: None if r["homeConf"] is None or r["awayConf"] is None else (2 if (r["homeConf"] in POWER) and (r["awayConf"] in POWER) else 0 if (r["homeConf"] not in POWER and r["awayConf"] not in POWER) else 1)
out = {}
for name, k in [("T15a mid vs mid", 0), ("T15b mid vs power", 1)]:
    tr = [r for r in TR if kind(r) == k]; te = [r for r in TE if kind(r) == k]
    arr = lambda rows, f: np.array([f(r) for r in rows], float)
    yt, ye = arr(tr, lambda r: r["y"]), arr(te, lambda r: r["y"])
    bt, be = L(arr(tr, lambda r: r["pm"])), L(arr(te, lambda r: r["pm"]))
    xt, xe = L(arr(tr, lambda r: r["dhrWp"])) - bt, L(arr(te, lambda r: r["dhrWp"])) - be
    dt, de = [r["day"] for r in tr], [r["day"] for r in te]
    print(f"\n{name}: train {len(tr)}, test {len(te)}")
    print(f"  log loss train: Polymarket {nll(sig(bt), yt).mean():.4f}, DHR {nll(sig(bt + xt), yt).mean():.4f} | test: Polymarket {nll(sig(be), ye).mean():.4f}, DHR {nll(sig(be + xe), ye).mean():.4f}")
    cv = {}
    for lam in [0.1, 1, 10, 30, 100, 300, 1000, 1e4]:
        tot = n = 0
        for a, v in folds(dt):
            b = ridge(xt[a], yt[a], bt[a], lam); tot += nll(sig(bt[v] + xt[v] * b), yt[v]).sum(); n += v.sum()
        cv[lam] = tot / n
    lam = min(cv, key=cv.get); w = ridge(xt, yt, bt, lam)
    gain = nll(sig(be), ye) - nll(sig(be + xe * w), ye); m, lo, hi = dayboot(gain, de)
    print(f"  CV lambda {lam:g}, weight on DHR's difference {w:+.3f}; test gain {m:+.4f} ({lo:+.4f} to {hi:+.4f}) -> {"PASS" if lo > 1e-5 else "fail (no difference)" if abs(m) < 1e-4 else "fail"}")
    res = {"train": len(tr), "test": len(te), "weight": round(float(w), 3), "gain": round(float(m), 4), "range": [round(float(lo), 4), round(float(hi), 4)], "pass": bool(lo > 1e-5),
           "llPmTest": round(float(nll(sig(be), ye).mean()), 4), "llDhrTest": round(float(nll(sig(be + xe), ye).mean()), 4)}
    if lo > 1e-5:  # T15c: bets at 2 cents after costs, on the side the blend favours over the market
        fair = sig(be + xe * w); pm = sig(be); roi = []; days = []
        for f, p, y, d in zip(fair, pm, ye, de):
            for side_f, side_p, won in [(f, p, y), (1 - f, 1 - p, 1 - y)]:
                c = allin(side_p)
                if side_f - c >= .02: roi.append(won / c - 1); days.append(d)
        if roi:
            m2, lo2, hi2 = dayboot(roi, days); res["T15c"] = {"bets": len(roi), "roi": round(float(m2), 4), "range": [round(float(lo2), 4), round(float(hi2), 4)], "pass": bool(lo2 > 0)}
            print(f"  T15c bets {len(roi)}, ROI {m2:+.1%} ({lo2:+.1%} to {hi2:+.1%}) -> {'PASS' if lo2 > 0 else 'fail'}")
    out[name.split()[0]] = res

p = "scripts/lib/situational-model.json"; m = json.load(open(p)); m["T15"] = out; json.dump(m, open(p, "w"), indent=1)
print("\nadded T15 to", p)
