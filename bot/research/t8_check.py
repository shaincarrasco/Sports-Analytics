"""Is the T8 live gain real, or is our score state just fresher than a stale price sample? Post-hoc checks that can only
weaken T8: they change how old each input may be, keep the same model and the same train/test seasons.
python3 bot/research/t8_check.py"""
import gzip, json, math, os, sys
import numpy as np
from scipy.stats import norm
R = os.path.expanduser("~/.hoops-bot/research")
G = lambda s: json.loads(gzip.open(f"{R}/season-{s}/games.json.gz").read())
F = lambda s: {r["id"]: r for r in json.loads(gzip.open(f"{R}/season-{s}/features.json.gz").read())}
clip = lambda p: min(.995, max(.005, p)); L = lambda p: math.log(clip(p) / (1 - clip(p))); sig = lambda z: 1 / (1 + np.exp(-z))
def allin(m): p = min(.999, m + .01); return p + .05 * p * (1 - p)
def samples(season, lag, maxage, delay=60):
    g, f = G(season), F(season); out = []
    for gi, (k, r) in enumerate(f.items()):
        x = g[k]; pl, hist = x["plays"], x["hist"]
        if r.get("tipPm") is None or not r.get("live"): continue
        tip, last = x["tip"], x["last"]; m0 = 11.5 * norm.ppf(clip(r["tipPm"])); i = j = 0; n = len(hist)
        for t in range(tip + 180, last - 60, 180):
            while i + 1 < len(pl) and pl[i + 1][0] <= t - lag: i += 1
            while j + 1 < n and hist[j + 1][0] <= t: j += 1
            s, h = pl[i], hist[j]
            if s[0] > t - lag or h[0] > t or t - h[0] > maxage: continue
            fill = next((p for ht, p in hist[j:] if t + delay <= ht <= t + delay + 120), None)
            rem = max(0, s[1] - min(40, t - lag - s[0])); mar = s[3] - s[4]; q = h[1]
            if fill is None or not .01 < q < .99: continue
            tm = rem / 2400; wp = L(norm.cdf((mar + (m0 * tm if s[2] <= 2 else 0)) / (11 * math.sqrt(tm) + .5))); b = L(q); lt = float(s[2] >= 2 and rem < 600); tp = L(r["tipPm"])
            out.append((gi, r["day"], r["y"], q, fill, b, wp - b, (wp - b) * lt, mar / math.sqrt(rem + 60), tp - b, (tp - b) * lt, b, b * lt))
    return out
def arr(o): return dict(g=np.array([x[0] for x in o]), d=np.array([x[1] for x in o]), y=np.array([x[2] for x in o], float), q=np.array([x[3] for x in o]), f=np.array([x[4] for x in o]), off=np.array([x[5] for x in o]), X=np.array([x[6:] for x in o], float))
def ridge(a, lam=3000):
    w = 5 / np.bincount(a["g"])[a["g"]]; b = np.zeros(a["X"].shape[1])
    for _ in range(60):
        p = sig(a["off"] + a["X"] @ b); g = a["X"].T @ (w * (p - a["y"])) + lam * b; H = (a["X"] * (w * p * (1 - p))[:, None]).T @ a["X"] + lam * np.eye(len(b)); s = np.linalg.solve(H, g); b -= s
        if abs(s).max() < 1e-9: break
    return b
nll = lambda p, y: -(y * np.log(np.clip(p, .005, .995)) + (1 - y) * np.log(np.clip(1 - p, .005, .995)))
def boot(v, d, n=3000):
    u, inv = np.unique(d, return_inverse=True); s = np.bincount(inv, v); c = np.bincount(inv); ix = np.random.default_rng(1).integers(0, len(u), (n, len(u))); m = s[ix].sum(1) / c[ix].sum(1); return v.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)
def pergame(a, v): w = 1 / np.bincount(a["g"])[a["g"]]; tot = np.bincount(a["g"], w * v); k = np.bincount(a["g"]) > 0; first = {}; [first.setdefault(g, d) for g, d in zip(a["g"], a["d"])]; return tot[k], np.array([first[g] for g in np.where(k)[0]])
print("state lag / max price age -> test gain over the price then | over the price a minute later (what we could buy) | 5c bets")
for lag, age in ((15, 150), (15, 20), (30, 60), (45, 150), (60, 150), (90, 150)):
    a, e = arr(samples("2025-11-03", lag, age)), arr(samples("2026-11-01", lag, age)); b = ridge(a); p = sig(e["off"] + e["X"] @ b)
    g1 = boot(*pergame(e, nll(e["q"], e["y"]) - nll(p, e["y"]))); g2 = boot(*pergame(e, nll(e["f"], e["y"]) - nll(p, e["y"])))
    roi, ds, seen = [], [], set()
    for k in range(len(p)):
        if e["g"][k] in seen: continue
        for mid, f, fl, w in ((e["q"][k], p[k], e["f"][k], e["y"][k]), (1 - e["q"][k], 1 - p[k], 1 - e["f"][k], 1 - e["y"][k])):
            if f - allin(mid) >= .05: c = allin(fl); roi.append(w / c - 1); ds.append(e["d"][k]); seen.add(e["g"][k]); break
    r = boot(np.array(roi), np.array(ds)) if roi else (float("nan"),) * 3
    print(f"  {lag:2d}s / {age:3d}s n={len(p):6d}  %+.4f (%+.4f to %+.4f) | %+.4f (%+.4f to %+.4f) | {len(roi)} bets ROI %+.3f (%+.3f to %+.3f)" % (g1 + g2 + r)); sys.stdout.flush()
