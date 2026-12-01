"""Round 2 trials T5-T9 (docs/parlay-advisor.md). Train = 2025-26 only; test = 2026-27 scored once with frozen weights.
Run after fetch-season.mjs and build-features.mjs for both seasons: python3 bot/research/round2.py"""
import gzip, json, math, os
import numpy as np
from scipy.special import erf
from sklearn.ensemble import GradientBoostingClassifier

R = os.path.expanduser("~/.hoops-bot/research")
load = lambda s: json.loads(gzip.open(f"{R}/season-{s}/features.json.gz").read())
TR, TE = load("2025-11-03"), load("2026-11-01")
clip = lambda p: np.clip(p, .005, .995)
L = lambda p: np.log(clip(p) / (1 - clip(p)))
sig = lambda z: 1 / (1 + np.exp(-z))
phi = lambda z: .5 * (1 + erf(np.asarray(z) / math.sqrt(2)))
RATE, HALF = .05, .01
def allin(mid): p = np.minimum(.999, mid + HALF); return p + RATE * p * (1 - p)
nll = lambda p, y: -(y * np.log(clip(p)) + (1 - y) * np.log(1 - clip(p)))

def dayboot(v, days, n=4000, seed=1):
    v, days = np.asarray(v, float), np.asarray(days)
    if len(v) == 0: return (float("nan"),) * 3
    u, inv = np.unique(days, return_inverse=True); s = np.bincount(inv, v); c = np.bincount(inv)
    rng = np.random.default_rng(seed); ix = rng.integers(0, len(u), (n, len(u)))
    m = s[ix].sum(1) / c[ix].sum(1)
    return v.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)

# ---------- pregame ----------
NAMES = ["dkml-pm", "dkspread-pm", "drift", "line move", "dhr-pm", "cap30-pm", "dhr-pm early", "rest", "neutral", "3pt luck off", "3pt luck def", "logit pm", "(dkml-pm)/ticks"]
def X(rows):
    out = []
    for r in rows:
        b = L(np.array(r["pm"])); dk = L(np.array(r["dk"])) - b if r["dk"] is not None else 0.
        sp = L(phi(-r["spread"] / 11.)) - b if r["spread"] is not None else 0.
        mv = (r["openSpread"] - r["spread"]) / 5 if r["spread"] is not None and r["openSpread"] is not None else 0.
        d, c = L(np.array(r["dhr"][1])) - b, L(np.array(r["cap30"][1])) - b
        out.append([dk, sp, b - L(np.array(r["pmEarly"])), mv, d, c, d * (r["n"] < 5), r["rest"] / 5, r["neutral"], r["luckOwn"] * 20, r["luckOpp"] * 20, b, dk / (1 + r["ticks"])])
    return np.array(out, float)
Y = lambda rows: np.array([r["y"] for r in rows], float)
B = lambda rows: L(np.array([r["pm"] for r in rows]))
def ridge(Xm, y, off, lam, w=None):
    w = np.ones(len(y)) if w is None else w
    b = np.zeros(Xm.shape[1])
    for _ in range(100):
        p = sig(off + Xm @ b); g = Xm.T @ (w * (p - y)) + lam * b; H = (Xm * (w * p * (1 - p))[:, None]).T @ Xm + lam * np.eye(len(b))
        s = np.linalg.solve(H, g); b -= s
        if abs(s).max() < 1e-9: break
    return b
def folds(days):
    m = np.array([d[:7] for d in days]); u = sorted(set(m))
    for k in range(1, len(u)):
        tr, va = np.isin(m, u[:k]), m == u[k]
        if va.sum() > 30: yield tr, va
Xt, yt, bt, dt = X(TR), Y(TR), B(TR), [r["day"] for r in TR]
Xe, ye, be, de = X(TE), Y(TE), B(TE), [r["day"] for r in TE]
print(f"train {len(TR)} games {min(dt)}..{max(dt)} | test {len(TE)} games {min(de)}..{max(de)}")
print("DK moneyline coverage", round(np.mean([r['dk'] is not None for r in TR]), 2), round(np.mean([r['dk'] is not None for r in TE]), 2))
def single(rows, f): return np.mean([nll(f(r), r["y"]) for r in rows if f(r) is not None])
print("\nSingle signals, log loss (train / test)")
for n, f in [("Polymarket", lambda r: r["pm"]), ("DraftKings ML", lambda r: r["dk"]), ("DK spread", lambda r: None if r["spread"] is None else phi(-r["spread"] / 11.)), ("DHR", lambda r: r["dhr"][1]), ("DHR cap30", lambda r: r["cap30"][1]), ("DHR cap20", lambda r: r["cap20"][1])]:
    print(f"  {n:14s} {single(TR, f):.4f} / {single(TE, f):.4f}")

def cv(fit_pred):
    tot = n = 0.
    for tr, va in folds(dt): p = fit_pred(tr, va); tot += nll(p, yt[va]).sum(); n += va.sum()
    return tot / n
base_cv = cv(lambda tr, va: sig(bt[va]))
def stack(cols):
    best = None
    for lam in (1, 3, 10, 30, 100, 300, 1000, 1e5):
        s = cv(lambda tr, va: sig(bt[va] + Xt[va][:, cols] @ ridge(Xt[tr][:, cols], yt[tr], bt[tr], lam)))
        if best is None or s < best[0]: best = (s, lam)
    b = ridge(Xt[:, cols], yt, bt, best[1]); return best, b, sig(be + Xe[:, cols] @ b)
from sklearn.base import BaseEstimator, ClassifierMixin
class PMInit(ClassifierMixin, BaseEstimator):
    def fit(self, X, y, sample_weight=None): self.classes_ = np.unique(y); return self
    def predict_proba(self, X): p = sig(X[:, 11]); return np.c_[1 - p, p]
    def predict(self, X): return (X[:, 11] > 0).astype(float)
def gbm(n, lr, leaf): return GradientBoostingClassifier(init=PMInit(), n_estimators=n, learning_rate=lr, max_depth=2, min_samples_leaf=leaf, subsample=.7, random_state=0)
preds, print_rows = {}, []
print(f"\nT5 combined models. CV log loss inside 2025-26: Polymarket alone {base_cv:.4f}")
for name, cols in [("T5a all signals", list(range(len(NAMES)))), ("T5c Polymarket + DK", [0, 1, 11])]:
    (s, lam), b, p = stack(cols); preds[name] = p; g = nll(sig(be), ye) - nll(p, ye)
    print(f"  {name:20s} cv {s:.4f} (lambda {lam:g}) | test {nll(p, ye).mean():.4f} vs Polymarket {nll(sig(be), ye).mean():.4f} | gain %+.4f (%+.4f to %+.4f)" % dayboot(g, de))
    print("     weights", {NAMES[c]: round(float(w), 3) for c, w in zip(cols, b)})
best = None
for n in (10, 30, 80):
    for leaf in (100, 300):
        s = cv(lambda tr, va: gbm(n, .05, leaf).fit(Xt[tr], yt[tr]).predict_proba(Xt[va])[:, 1]); best = min(best or (9,), (s, n, leaf))
m = gbm(best[1], .05, best[2]).fit(Xt, yt); p = m.predict_proba(Xe)[:, 1]; preds["T5b boosting"] = p
print(f"  {'T5b boosting':20s} cv {best[0]:.4f} (trees {best[1]}, leaf {best[2]}) | test {nll(p, ye).mean():.4f} | gain %+.4f (%+.4f to %+.4f)" % dayboot(nll(sig(be), ye) - nll(p, ye), de))
print("     importance", sorted(zip(NAMES, m.feature_importances_.round(2)), key=lambda x: -x[1])[:5])

print("\nT6 capped DHR against DHR as it is (gain > 0 is better)")
for k in ("cap20", "cap30"):
    f = lambda rows: nll(np.array([r["dhr"][1] for r in rows]), Y(rows)) - nll(np.array([r[k][1] for r in rows]), Y(rows))
    print(f"  {k}: train %+.4f (%+.4f to %+.4f)" % dayboot(f(TR), dt), "| test %+.4f (%+.4f to %+.4f)" % dayboot(f(TE), de))

best_name = min(preds, key=lambda k: {"T5a all signals": stack(list(range(len(NAMES))))[0][0], "T5c Polymarket + DK": stack([0, 1, 11])[0][0], "T5b boosting": best[0]}[k])
print(f"\nT7 bets from the model with the best train CV: {best_name}")
for thr in (.02, .03):
    roi, ds = [], []
    for p, r in zip(preds[best_name], TE):
        for mid, f, w in ((r["pm"], p, r["y"]), (1 - r["pm"], 1 - p, 1 - r["y"])):
            c = float(allin(mid))
            if f - c >= thr: roi.append(w / c - 1); ds.append(r["day"]); break
    print(f"  thr {thr}: {len(roi)} bets ROI %+.3f (%+.3f to %+.3f)" % dayboot(roi, ds))

# ---------- live ----------
LN = ["wp-px", "wp-px late", "margin/sqrt(t)", "tip-px", "tip-px late", "logit px", "logit px late"]
def liveX(rows):
    Xs, off, y, g, d, px, fl = [], [], [], [], [], [], []
    for i, r in enumerate(rows):
        if not r.get("live"): continue
        m0 = 11.5 * float(__import__("scipy.stats", fromlist=["norm"]).norm.ppf(float(clip(r["tipPm"]))))
        for rem, mar, per, q, f in r["live"]:
            if not .01 < q < .99: continue
            t = max(0, rem) / 2400; wp = L(phi((mar + (m0 * t if per <= 2 else 0)) / (11 * math.sqrt(t) + .5))); b = L(np.array(q)); lt = float(per >= 2 and rem < 600); tp = L(np.array(r["tipPm"]))
            Xs.append([wp - b, (wp - b) * lt, mar / math.sqrt(rem + 60), tp - b, (tp - b) * lt, b, b * lt]); off.append(b); y.append(r["y"]); g.append(i); d.append(r["day"]); px.append(q); fl.append(f)
    return np.array(Xs, float), np.array(off, float), np.array(y, float), np.array(g), np.array(d), np.array(px), fl
A, ao, ay, ag, ad, apx, afl = liveX(TR); E, eo, ey, eg, ed, epx, efl = liveX(TE)
wt = 1 / np.bincount(ag)[ag]
print(f"\nT8 live: train {len(ay)} samples in {len(set(ag))} games, test {len(ey)} in {len(set(eg))}")
def lcv(lam):
    tot = n = 0
    for tr, va in folds(ad): b = ridge(A[tr], ay[tr], ao[tr], lam, wt[tr] * 5); tot += (wt[va] * nll(sig(ao[va] + A[va] @ b), ay[va])).sum(); n += wt[va].sum()
    return tot / n
ls, lam = min((lcv(l), l) for l in (3, 30, 300, 3000, 1e5)); b = ridge(A, ay, ao, lam, wt * 5)
p = sig(eo + E @ b); ew = 1 / np.bincount(eg)[eg]
gain = np.bincount(eg, ew * (nll(sig(eo), ey) - nll(p, ey))); cnt = np.bincount(eg); keep = cnt > 0; gd = np.array([TE[i]["day"] for i in range(len(gain))])[keep]
print(f"  cv {ls:.4f} vs Polymarket {((wt * nll(sig(ao), ay)).sum() / wt.sum()):.4f} (all train) lambda {lam:g} | test per-game gain %+.4f (%+.4f to %+.4f)" % dayboot(gain[keep], gd))
print("     weights", dict(zip(LN, b.round(3))))
print("T9 live bets, first signal per game")
for thr in (.03, .05):
    roi, ds, seen = [], [], set()
    for k in range(len(ey)):
        if eg[k] in seen or efl[k] is None: continue
        for mid, f, fill, w in ((epx[k], p[k], efl[k], ey[k]), (1 - epx[k], 1 - p[k], 1 - efl[k], 1 - ey[k])):
            if f - float(allin(mid)) >= thr: c = float(allin(fill)); roi.append(w / c - 1); ds.append(ed[k]); seen.add(eg[k]); break
    print(f"  thr {thr}: {len(roi)} bets ROI %+.3f (%+.3f to %+.3f)" % dayboot(roi, ds))
json.dump({"names": NAMES, "cols": [0, 1, 11]}, open(f"{R}/round2-meta.json", "w"))

# ---------- is the machinery able to find signal? (sanity, not a trial) ----------
print("\nSanity")
print("  T5a CV by lambda", {l: round(cv(lambda tr, va: sig(bt[va] + Xt[va] @ ridge(Xt[tr], yt[tr], bt[tr], l))), 4) for l in (1, 10, 100, 1000, 1e5)}, "Polymarket alone", round(base_cv, 4))
hd = L(np.array([r["dhr"][1] for r in TR])); he = L(np.array([r["dhr"][1] for r in TE]))
D, De = (bt - hd)[:, None], (be - he)[:, None]; w = ridge(D, yt, hd, 1)
print(f"  start from DHR, offer Polymarket: weight {w[0]:.2f} (should be near 1), test {nll(sig(he), ye).mean():.4f} -> {nll(sig(he + De @ w), ye).mean():.4f}")
ks = np.array([r["dhr"][1] for r in TE]); bl = [(q, nll(sig((1 - q) * he + q * L(np.array([0.5 if r['spread'] is None else phi(-r['spread'] / 11.) for r in TE]))), ye).mean()) for q in (0, .25, .5, .75, 1)]
print("  no Polymarket: DHR blended with the DK spread, test log loss by DK share", [(q, round(v, 4)) for q, v in bl])
rng = np.random.default_rng(0); z = rng.normal(size=len(yt)) + .5 * (yt - sig(bt)) / .4; s = cv(lambda tr, va: sig(bt[va] + z[va, None] @ ridge(z[tr, None], yt[tr], bt[tr], 10)))
print(f"  planted weak signal: CV {base_cv:.4f} -> {s:.4f} (must fall)")
bw = np.concatenate([np.where(va)[0] for _, va in folds(ad)]); print(f"  T8 CV on the same folds: combined {ls:.4f}, Polymarket live price {(wt[bw] * nll(sig(ao[bw]), ay[bw])).sum() / wt[bw].sum():.4f}")
