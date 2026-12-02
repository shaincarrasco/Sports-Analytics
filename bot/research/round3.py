"""Round 3 trials T12-T14 (docs/parlay-advisor.md): schedule and situation factors on top of DHR and on top of Polymarket.
Train = 2025-26 (time-ordered cross-validation picks the ridge strength); test = 2026-27 to date, scored once.
Run after build-features.mjs and situational.mjs for both seasons: python3 bot/research/round3.py
Writes scripts/lib/situational-model.json (the T14 points per factor and the verdicts) for the site and the bot."""
import gzip, json, os
import numpy as np

R = os.path.expanduser("~/.hoops-bot/research")
load = lambda s: json.loads(gzip.open(f"{R}/season-{s}/situational.json.gz").read())
TR, TE = load("2025-11-03"), load("2026-11-01")
F = TR["factors"]; tr, te = TR["rows"], TE["rows"]
clip = lambda p: np.clip(p, .005, .995)
L = lambda p: np.log(clip(p) / (1 - clip(p)))
sig = lambda z: 1 / (1 + np.exp(-z))
nll = lambda p, y: -(y * np.log(clip(p)) + (1 - y) * np.log(1 - clip(p)))

def dayboot(v, days, n=4000, seed=1):
    v, days = np.asarray(v, float), np.asarray(days)
    u, inv = np.unique(days, return_inverse=True); s = np.bincount(inv, v); c = np.bincount(inv)
    rng = np.random.default_rng(seed); ix = rng.integers(0, len(u), (n, len(u)))
    m = s[ix].sum(1) / c[ix].sum(1)
    return v.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)

def ridge(Xm, y, off, lam):
    b = np.zeros(Xm.shape[1])
    for _ in range(100):
        p = sig(off + Xm @ b); g = Xm.T @ (p - y) + lam * b; H = (Xm * (p * (1 - p))[:, None]).T @ Xm + lam * np.eye(len(b))
        s = np.linalg.solve(H, g); b -= s
        if abs(s).max() < 1e-9: break
    return b

def folds(days):
    m = np.array([d[:7] for d in days]); u = sorted(set(m))
    for k in range(1, len(u)):
        a, v = np.isin(m, u[:k]), m == u[k]
        if v.sum() > 30: yield a, v

X = lambda rows: np.array([r["x"] for r in rows], float)
Y = lambda rows: np.array([r["y"] for r in rows], float)
D = lambda rows: [r["day"] for r in rows]
Xt, Xe, yt, ye, dt, de = X(tr), X(te), Y(tr), Y(te), D(tr), D(te)
mu, sd = Xt.mean(0), Xt.std(0); sd[sd == 0] = 1
St, Se = (Xt - mu) / sd, (Xe - mu) / sd
print(f"train {len(tr)} games {min(dt)}..{max(dt)} | test {len(te)} games {min(de)}..{max(de)}")

# ---------- T14: points beyond DHR, least squares on the DHR miss ----------
def ols(Xm, r):
    A = np.column_stack([np.ones(len(r)), Xm]); b, *_ = np.linalg.lstsq(A, r, rcond=None)
    e = r - A @ b; s2 = e @ e / (len(r) - A.shape[1]); se = np.sqrt(np.diag(s2 * np.linalg.inv(A.T @ A)))
    return b, se
rt = np.array([r["margin"] - r["dhrMargin"] for r in tr]); re_ = np.array([r["margin"] - r["dhrMargin"] for r in te])
bt, st_ = ols(Xt, rt); be, se_ = ols(Xe, re_)
print("\nT14 points added to the home margin beyond DHR, per unit (train 2025-26 | test 2026-27)")
print(f"  {'intercept':10s} {bt[0]:+.2f} ± {st_[0]:.2f} | {be[0]:+.2f} ± {se_[0]:.2f}")
t14 = {}
for i, k in enumerate(F):
    c, s, ce, cs = bt[i + 1], st_[i + 1], be[i + 1], se_[i + 1]
    t14[k] = {"points": round(float(c), 3), "se": round(float(s), 3), "t": round(float(c / s), 2), "test": round(float(ce), 3), "testSe": round(float(cs), 3), "sameSign": bool(np.sign(c) == np.sign(ce))}
    print(f"  {k:10s} {c:+.3f} ± {s:.3f} (t {c / s:+.1f}) | {ce:+.3f} ± {cs:.3f} {'same sign' if np.sign(c) == np.sign(ce) else 'FLIPS'}")
pe = np.array([r["dhrMargin"] for r in te]) + bt[0] + Xe @ bt[1:]
print(f"  test margin MAE: DHR {np.mean(np.abs(re_)):.3f}, DHR + factors {np.mean(np.abs(np.array([r['margin'] for r in te]) - pe)):.3f}")
pe0 = np.array([r["dhrMargin"] for r in te]) + bt[0]
print(f"  test margin MAE: DHR + intercept only {np.mean(np.abs(np.array([r['margin'] for r in te]) - pe0)):.3f}")

# ---------- T12 / T13: logistic on a base logit plus the factors ----------
LAMS = [0.3, 1, 3, 10, 30, 100, 300, 1000, 3000, 1e4, 1e5]
def trial(name, base_t, base_e):
    cv = {}
    for lam in LAMS:
        tot = n = 0
        for a, v in folds(dt):
            b = ridge(St[a], yt[a], base_t[a], lam); tot += nll(sig(base_t[v] + St[v] @ b), yt[v]).sum(); n += v.sum()
        cv[lam] = tot / n
    base_cv = np.mean(np.concatenate([nll(sig(base_t[v]), yt[v]) for _, v in folds(dt)]))
    lam = min(cv, key=cv.get); b = ridge(St, yt, base_t, lam)
    gain = nll(sig(base_e), ye) - nll(sig(base_e + Se @ b), ye); m, lo, hi = dayboot(gain, de)
    ok = lo > 0
    print(f"\n{name}: cross-validation picks lambda {lam:g} ({cv[lam]:.4f} against {base_cv:.4f} for the base alone)")
    print(f"  test log loss {np.mean(nll(sig(base_e + Se @ b), ye)):.4f} against {np.mean(nll(sig(base_e), ye)):.4f}; gain {m:+.4f} ({lo:+.4f} to {hi:+.4f}) -> {'PASS' if ok else 'fail'}")
    print("  weights (per train SD): " + ", ".join(f"{k} {w:+.3f}" for k, w in zip(F, b)))
    return {"lambda": lam, "cv": round(float(cv[lam]), 4), "baseCv": round(float(base_cv), 4), "gain": round(float(m), 4), "range": [round(float(lo), 4), round(float(hi), 4)], "pass": bool(ok), "weights": {k: round(float(w / s), 4) for k, w, s in zip(F, b, sd)}}

bd_t, bd_e = L(np.array([r["dhrWp"] for r in tr])), L(np.array([r["dhrWp"] for r in te]))
bp_t, bp_e = L(np.array([r["pm"] for r in tr])), L(np.array([r["pm"] for r in te]))
t12 = trial("T12 DHR + factors", bd_t, bd_e)
t13 = trial("T13 Polymarket + factors", bp_t, bp_e)

print("\nOne factor at a time on top of DHR (unregistered, descriptive): test gain")
for i, k in enumerate(F):
    b = ridge(St[:, [i]], yt, bd_t, 1.0); g = nll(sig(bd_e), ye) - nll(sig(bd_e + Se[:, [i]] @ b), ye); m, lo, hi = dayboot(g, de)
    print(f"  {k:10s} {m:+.4f} ({lo:+.4f} to {hi:+.4f})")

out = {"registered": "docs/parlay-advisor.md, round 3", "trainedOn": f"{min(dt)}..{max(dt)}", "testedOn": f"{min(de)}..{max(de)}", "trainGames": len(tr), "testGames": len(te),
       "intercept": round(float(bt[0]), 3), "points": t14, "T12": t12, "T13": t13}
with open("scripts/lib/situational-model.json", "w") as f: json.dump(out, f, indent=1)
print("\nwrote scripts/lib/situational-model.json")
