// Which of Polymarket's two outcomes is the home side, by name, for the Sportsbook (docs/sportsbook.md) when neither the
// bot's homeIdx nor its v2 `pm.tokens` says so. Getting this wrong books a paper bet on the other team, so it only
// answers when the names settle it beyond doubt and returns null otherwise (the slips then refuse the bet).
//
// Polymarket names teams "Michigan State Spartans" where the bot says "Michigan St", and players "Jannik Sinner" where
// a feed may say "Sinner" or "J. Sinner". A name matches an outcome when it is the same (letters and digits only,
// accents dropped), when one is a prefix of the other ("michiganst" → "michiganstatespartans"), when its words sit
// inside the outcome's words ("Sinner" in "Jannik Sinner"), or for players by surname and first initial.
// Of the two ways to pair the sides with the outcomes, exactly one may have both sides matching their own outcome;
// and an outcome one side matches exactly can't be claimed by the other side's looser match. Otherwise: null.

/** Lowercase letters and digits only, accents dropped (scripts/lib/polymarket.mjs's norm). */
export const squashName = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

type Name = { sq: string; w: string[] };
const nameOf = (s: string): Name => ({ sq: squashName(s), w: words(s) });

/** x's words, in order, somewhere inside o's words. */
function wordsInside(x: string[], o: string[]) {
  if (!x.length || x.length > o.length || x.join("").length < 3) return false;
  for (let i = 0; i + x.length <= o.length; i++) if (x.every((t, j) => o[i + j] === t)) return true;
  return false;
}
/** "J. Sinner" and "Jannik Sinner": the same last word (3+ letters) and the same first initial. */
function sameSurname(x: string[], o: string[]) {
  if (x.length < 2 || o.length < 2) return false;
  const a = x[x.length - 1], b = o[o.length - 1];
  return a === b && a.length >= 3 && x[0][0] === o[0][0];
}
/** 2: the same name. 1: a looser match. 0: none. */
function level(o: Name, x: Name): 0 | 1 | 2 {
  if (!o.sq || !x.sq) return 0;
  if (o.sq === x.sq) return 2;
  if (o.sq.startsWith(x.sq) || x.sq.startsWith(o.sq)) return 1;
  if (wordsInside(x.w, o.w) || wordsInside(o.w, x.w) || sameSurname(x.w, o.w)) return 1;
  return 0;
}

/**
 * The index (0 or 1) of the home side among Polymarket's two outcomes, or null when the names don't settle it safely.
 * Pure; see the file comment for the rules.
 */
export function homeIdxByNames(outcomes: readonly string[], home: string, away: string): 0 | 1 | null {
  if (outcomes.length !== 2) return null;
  const o = outcomes.map(nameOf), h = nameOf(home), a = nameOf(away);
  if (!h.sq || !a.sq || h.sq === a.sq || o[0].sq === o[1].sq) return null;
  const lv = [[level(o[0], h), level(o[1], h)], [level(o[0], a), level(o[1], a)]]; // lv[side][outcome], side 0 home, 1 away
  // Pairing: home on outcome i, away on 1 - i. Each side must match its outcome, and must not take an outcome the
  // other side names exactly unless it names it exactly too.
  const ok = (i: 0 | 1) => {
    const j = (1 - i) as 0 | 1;
    if (!lv[0][i] || !lv[1][j]) return false;
    if (lv[1][i] === 2 && lv[0][i] !== 2) return false;
    if (lv[0][j] === 2 && lv[1][j] !== 2) return false;
    return true;
  };
  const a0 = ok(0), a1 = ok(1);
  return a0 === a1 ? null : a0 ? 0 : 1;
}
