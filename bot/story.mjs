// Why a finished game went the way it did for the bot, in plain words, for the site's Games tab. Since 2026-12-07:
// Shain asked to see past games in depth, including why the bot lost. Works on one game from the published snapshot
// (bot/publish.mjs: forecasts at the start, the bot's bets, the price path and the final score). Pure, no clock.

/** The forecasters a game can carry, in display order; lp is the learning model's chance, made before it saw the game. */
export const SOURCES = [
  { key: "pm", name: "Polymarket" }, { key: "espn", name: "ESPN's model" }, { key: "book", name: "DraftKings" },
  { key: "dhr", name: "DHR" }, { key: "lp", name: "Learning model" },
];
const pct = p => `${Math.round(p * 100)}%`;
const cents = p => `${Math.round(p * 100)}¢`;
const usd = v => `$${Math.abs(v).toFixed(2)}`;
const other = s => (s === "home" ? "away" : "home");

/** Each forecaster's chance for the home side, where the game has one. */
export function sourcesOf(game) {
  const f = { ...(game.f ?? {}), lp: game.lp ?? null };
  return SOURCES.filter(s => f[s.key] != null).map(s => ({ ...s, home: f[s.key] }));
}

/** The in-game stretch of a path for one side: its chance and its lead at each look. */
function livePath(game, side) {
  return (game.path ?? []).filter(p => p[2] != null).map(([t, p, m]) => ({ t, p: side === "home" ? p : 1 - p, lead: side === "home" ? m : -m }));
}

/**
 * The story of one finished game: a short tag ("Upset", "Blown lead", ...), a headline and a few plain sentences.
 * tone is win, loss, void or none (the bot had no money in it).
 */
export function story(game) {
  const lines = []; // the final score is shown beside the story, so it isn't repeated here
  if (game.result === "void") return { tag: "Void", tone: "void", headline: "Cancelled or postponed: stakes returned.", lines };
  const win = game.result, winner = game[win], src = sourcesOf(game);
  const pm = game.f?.pm ?? null;
  const chanceFor = (s, side) => (side === "home" ? s.home : 1 - s.home);

  if (!game.fills?.length) {
    const fav = pm == null ? null : pm >= 0.5 ? "home" : "away";
    const tag = fav == null ? "Not traded" : fav === win ? "Favourite won" : "Upset";
    if (fav != null) lines.unshift(`Polymarket had ${game[fav]} at ${pct(chanceFor({ home: pm }, fav))} at the start; ${winner} won.`);
    return { tag, tone: "none", headline: `${winner} won. The bot had no money in it${game.skip ? ` (${game.skip})` : ""}.`, lines };
  }

  // The side with the most money on it is the bet; a second side is mentioned.
  const by = side => game.fills.filter(f => f.side === side);
  const money = side => by(side).reduce((s, f) => s + f.cost, 0);
  const side = money("home") >= money("away") ? "home" : "away", team = game[side], fs = by(side);
  const price = fs.reduce((s, f) => s + f.price * f.cost, 0) / fs.reduce((s, f) => s + f.cost, 0);
  const won = side === win, pnl = game.pnl ?? 0;
  const path = livePath(game, side);
  const peak = path.length ? path.reduce((a, b) => (b.p > a.p ? b : a)) : null;
  const low = path.length ? path.reduce((a, b) => (b.p < a.p ? b : a)) : null;

  let tag;
  if (won) tag = price < 0.4 ? "Underdog came through" : low && low.p < 0.3 ? "Comeback" : "Favourite held";
  else tag = peak && peak.p >= 0.8 && peak.p > price + 0.1 ? "Blown lead" : price >= 0.75 ? "Upset" : price <= 0.35 ? "Longshot" : "Close call";

  lines.unshift(`The bot backed ${team} at ${cents(price)}: the market was saying ${team} wins ${pct(price)} of the time.`);
  if (by(other(side)).length) lines.push(`It also had ${usd(money(other(side)))} on ${game[other(side)]}.`);
  if (fs.every(f => f.strat === "maker_join")) lines.push(`${team} was picked by a coin flip on purpose: resting bids test the price, not the pick.`);
  if (won) lines.push(price >= 0.5 ? `Favourites at that price win about ${pct(price)} of the time, so this was the expected result.` : `At ${cents(price)} a bet like this wins about ${pct(price)} of the time; this one did.`);
  else lines.push(price >= 0.5 ? `Favourites at that price still lose about ${pct(1 - price)} of the time; this was one of those.` : `At ${cents(price)} a bet like this loses about ${pct(1 - price)} of the time. It pays off only if bets like it win more often than ${pct(price)}.`);

  // What the forecasters said at the start about the side the bot backed.
  if (src.length) {
    const list = src.map(s => `${s.name} ${pct(chanceFor(s, side))}`).join(", ");
    const against = src.filter(s => chanceFor(s, side) < 0.5);
    if (!won && chanceFor({ home: pm ?? 0.5 }, side) >= 0.5) {
      lines.push(against.length ? `Warning signs: ${against.map(s => `${s.name} had ${winner} at ${pct(chanceFor(s, win))}`).join("; ")}.` : `Every forecaster had ${team} favoured (${list}). Nobody saw it coming.`);
    } else lines.push(`At the start the forecasters had ${team} at: ${list}.`);
    const best = src.length > 1 ? src.reduce((a, b) => (chanceFor(b, win) > chanceFor(a, win) ? b : a)) : null;
    if (best) lines.push(`Closest call: ${best.name}, with ${winner} at ${pct(chanceFor(best, win))}.`);
  }

  // How the game went for that side, from the price during it.
  if (peak && low) {
    const lead = x => (x.lead == null || x.lead === 0 ? "tied" : x.lead > 0 ? `up ${x.lead}` : `down ${-x.lead}`);
    if (!won && tag === "Blown lead") lines.push(`${team} got to ${pct(peak.p)} to win (${lead(peak)}), then lost it.`);
    else if (won && low.p < 0.3) lines.push(`${team} fell to ${pct(low.p)} (${lead(low)}) before coming back.`);
    else lines.push(`During the game ${team} ranged from ${pct(low.p)} (${lead(low)}) to ${pct(peak.p)} (${lead(peak)}).`);
  }

  const headline = `${pnl >= 0 ? "Won" : "Lost"} ${usd(pnl)} backing ${team} at ${cents(price)}.`;
  return { tag, tone: won ? "win" : "loss", headline, lines, side, price };
}
