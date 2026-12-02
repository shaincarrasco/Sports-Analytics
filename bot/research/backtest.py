"""Pre-registered tests T1-T3 from docs/parlay-advisor.md. Input: ~/.hoops-bot/research (bot/research/fetch-history.mjs).
Run: python3 bot/research/backtest.py   (needs numpy)"""
import json, math, os, bisect
import numpy as np

R = os.path.expanduser("~/.hoops-bot/research")
G = json.load(open(f"{R}/joined.json"))
SPLIT = "2026-11-20"
RATE, HALF = 0.05, 0.01
phi = lambda z: 0.5 * (1 + math.erf(z / math.sqrt(2)))
def probit(p):
    lo, hi = -6.0, 6.0
    for _ in range(60):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if phi(m) < p else (lo, m)
    return (lo + hi) / 2
clip = lambda p: min(0.995, max(0.005, p))
logit = lambda p: math.log(clip(p) / (1 - clip(p)))
imp = lambda a: None if a is None else (100 / (a + 100) if a > 0 else -a / (-a + 100))
def devig(h, a):
    h, a = imp(h), imp(a)
    return None if h is None or a is None else h / (h + a)
allin = lambda mid: (lambda p: p + RATE * p * (1 - p))(min(0.999, mid + HALF))

def book_p(j):
    for l in (j["closing"], j["line"]):
        if not l: continue
        p = devig(l.get("homeML"), l.get("awayML"))
        if p: return p, "ml"
        if l.get("spread") is not None: return phi(-l["spread"] / 11.0), "spread"
    return None, None

def boot(x, n=4000, seed=1):
    x = np.array(x); rng = np.random.default_rng(seed)
    if len(x) == 0: return (float("nan"),) * 3
    m = np.array([x[rng.integers(0, len(x), len(x))].mean() for _ in range(n)])
    return x.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)

# ---------- rows ----------
rows = []
for j in G:
    t0 = int(__import__("datetime").datetime.fromisoformat(j["start"].replace("Z", "+00:00")).timestamp())
    pre = [p for t, p in j["hist"] if t0 - 3600 <= t <= t0 - 600]
    b, src = book_p(j)
    if not pre or b is None: continue
    rows.append(dict(j=j, t0=t0, pm=pre[-1], book=b, src=src, model=j["model"]["homeWinProb"], y=j["homeWon"], train=j["day"] < SPLIT))
tr, te = [r for r in rows if r["train"]], [r for r in rows if not r["train"]]
print(f"games {len(G)} usable {len(rows)} train {len(tr)} holdout {len(te)}; book from ML {sum(r['src']=='ml' for r in rows)}")

def fit(rs, keys, l2=1.0):
    X = np.array([[logit(r[k]) for k in keys] for r in rs]); y = np.array([r["y"] for r in rs]); w = np.full(len(keys), 1 / len(keys))
    for _ in range(200):
        p = 1 / (1 + np.exp(-X @ w)); g = X.T @ (p - y) + l2 * (w - 1 / len(keys)); H = (X * (p * (1 - p))[:, None]).T @ X + l2 * np.eye(len(keys))
        s = np.linalg.solve(H, g); w = w - s
        if abs(s).max() < 1e-9: break
    return w
def ll(rs, f): return -np.mean([math.log(f(r) if r["y"] else 1 - f(r)) for r in rs])
blend = lambda keys, w: (lambda r: 1 / (1 + math.exp(-sum(wi * logit(r[k]) for wi, k in zip(w, keys)))))
print("\nT1 log loss (train / holdout)")
for k in ("pm", "book", "model"): print(f"  {k:6s} {ll(tr, lambda r: clip(r[k])):.4f} / {ll(te, lambda r: clip(r[k])):.4f}")
K = ["pm", "book", "model"]; W = fit(tr, K); F = blend(K, W)
print("  blend ", dict(zip(K, W.round(3))), f"{ll(tr, F):.4f} / {ll(te, F):.4f}")
for ks in (["pm", "book"], ["pm", "model"]):
    w = fit(tr, ks); print("   sub ", dict(zip(ks, w.round(3))), f"{ll(te, blend(ks, w)):.4f}")
d = [(-math.log(clip(r["pm"]) if r["y"] else 1 - clip(r["pm"]))) - (-math.log(F(r) if r["y"] else 1 - F(r))) for r in te]
print("  holdout log-loss gain over Polymarket: %.4f (%.4f to %.4f)" % boot(d))

print("\nT2 pregame, 1 bet per game (per $1 staked)")
def t2(rs, thr, f):
    out = []
    for r in rs:
        for p, fair, won in ((r["pm"], f(r), r["y"]), (1 - r["pm"], 1 - f(r), 1 - r["y"])):
            c = allin(p)
            if fair - c >= thr and 0 < c < 1: out.append((won / c - 1)); break
    return out
for thr in (.01, .02, .03):
    a, b = t2(tr, thr, F), t2(te, thr, F)
    print(f"  thr {thr:.2f}: train n={len(a)} ROI {np.mean(a) if a else float('nan'):+.3f} | holdout n={len(b)} ROI %+.3f (%+.3f to %+.3f)" % boot(b))
naive = t2(te, .03, lambda r: r["model"]); print("  reference: raw DHR vs Polymarket, 3c: n=%d ROI %+.3f (%+.3f to %+.3f)" % ((len(naive),) + boot(naive)))

# ---------- T3 ----------
def secs(cd):
    try:
        if ":" in cd: m, s = cd.split(":"); return int(m) * 60 + float(s)
        return float(cd)
    except Exception: return None
def wp(margin, rem, m0):
    r = max(0, rem) / 2400
    return phi((margin + m0 * r) / (11 * math.sqrt(r) + 0.5))
live, nogame = [], 0
for r in rows:
    j = r["j"]; pth = f"{R}/plays/{j['espnId']}.json"
    if not os.path.exists(pth): nogame += 1; continue
    P = json.load(open(pth)); pl = P["plays"]
    if len(pl) < 50: nogame += 1; continue
    pl.sort(key=lambda x: x[0])
    fh, fa = pl[-1][3], pl[-1][4]; sc = j["score"]
    if (fh, fa) == (sc["homeScore"], sc["awayScore"]): sw = 1
    elif (fa, fh) == (sc["homeScore"], sc["awayScore"]): sw = -1
    else: nogame += 1; continue
    tip = pl[0][0]; ht = [t for t, _ in j["hist"]]
    i0 = bisect.bisect_right(ht, tip) - 1
    if i0 < 0 or tip - ht[i0] > 900: nogame += 1; continue
    ptip = clip(j["hist"][i0][1]); m0 = probit(ptip) * 11.5
    states = []
    for t, per, cd, h, a in pl:
        s = secs(cd or "")
        if s is None or per is None: continue
        rem = (2 - per) * 1200 + s if per <= 2 else s
        states.append((t, rem, sw * (h - a), per))
    live.append(dict(r=r, states=states, st=[s[0] for s in states], m0=m0, ht=ht, hist=j["hist"], tip=tip, end=states[-1][0]))
print(f"\nT3 live: {len(live)} games with wall-clock plays ({nogame} unusable)")
def t3(gs, thr, lag=15):
    out = []
    for g in gs:
        done = False
        for t in range(g["tip"] + 120, g["end"] - 60, 60):
            k = bisect.bisect_right(g["st"], t - lag) - 1
            if k < 0: continue
            _, rem, mar, per = g["states"][k]
            i = bisect.bisect_right(g["ht"], t) - 1
            if i < 0 or t - g["ht"][i] > 120: continue
            f, p = wp(mar, rem, g["m0"] if per <= 2 else 0), g["hist"][i][1]
            for side, (fair, price) in enumerate(((f, p), (1 - f, 1 - p))):
                if fair - allin(price) >= thr:
                    n = bisect.bisect_left(g["ht"], t + 60)
                    if n >= len(g["ht"]) or g["ht"][n] > t + 180: continue
                    q = g["hist"][n][1]; q = q if side == 0 else 1 - q
                    c = allin(q)
                    if not 0 < c < 1: continue
                    won = g["r"]["y"] if side == 0 else 1 - g["r"]["y"]
                    out.append((won / c - 1, c, rem)); done = True; break
            if done: break
    return out
ltr, lte = [g for g in live if g["r"]["train"]], [g for g in live if not g["r"]["train"]]
for thr in (.03, .05, .08):
    a, b = t3(ltr, thr), t3(lte, thr)
    print(f"  thr {thr:.2f}: train n={len(a)} ROI %+.3f (%+.3f to %+.3f)" % boot([x[0] for x in a]), f"| holdout n={len(b)} avg cost {np.mean([x[1] for x in b]) if b else 0:.2f} ROI %+.3f (%+.3f to %+.3f)" % boot([x[0] for x in b]))

print("\nCalibration of live fair vs Polymarket, one sample per 5 min (log loss, holdout)")
LF, LP = [], []
for g in lte:
    for t in range(g["tip"] + 300, g["end"] - 60, 300):
        k = bisect.bisect_right(g["st"], t - 15) - 1; i = bisect.bisect_right(g["ht"], t) - 1
        if k < 0 or i < 0: continue
        _, rem, mar, per = g["states"][k]; f, p, y = clip(wp(mar, rem, g["m0"] if per <= 2 else 0)), clip(g["hist"][i][1]), g["r"]["y"]
        LF.append(-math.log(f if y else 1 - f)); LP.append(-math.log(p if y else 1 - p))
print(f"  our live WP {np.mean(LF):.4f}  Polymarket {np.mean(LP):.4f}  n={len(LF)}")
