// Checks the Gold and Crystals economy without a chain or a server, so it runs on any system:
//   npm run economy-check
// It uses its own temporary data folder and never touches .data.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ff-economy-"));
Object.assign(process.env, { STAKECLASH_DATA_DIR: dir, NETWORK: "devnet", SOLANA_RPC_URL: "http://127.0.0.1:9", CHAIN_PROGRAM: "off", GEMINI_MODE: "mock", GEMINI_BASE_URL: "http://127.0.0.1:9", INTEL: "off" });

const { GOLD, TIERS, betEstimate, betPool, duelPot, entryPot } = await import("../shared/rules.js");
const { db } = await import("../server/db");
const { newPlayer, moveGold, addCrystals, upgradeUnit, unlockAbility, vaultCap } = await import("../server/players");
const { enter, predict, devEnd, gemini, tick } = await import("../server/bounties");
const { settleDuel } = await import("../server/colosseum");
const { withdrawLegacy } = await import("../server/legacy");
const { checkPayment, creditGold, goldMemo, lamportsFor } = await import("../server/goldshop");
const { migrateEconomy, migrateSave } = await import("../server/migrate");

let passed = 0;
let failed = 0;
const ok = (cond: unknown, what: string) => {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? "  ok " : "FAIL "} ${what}`);
};
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const refuses = async (fn: () => unknown) => {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
};

// ── Money math ──
let balanced = true;
for (let pot = 0; pot <= 2500; pot++)
  for (let n = 0; n <= 5; n++) {
    const r = entryPot(pot, n);
    if (n && (sum(r.prizes) + r.cut !== pot || r.prizes.some((x: number) => x < 0))) balanced = false;
  }
ok(balanced, "entry pots: prizes + cut always equal the fees, for every pot up to 2,500 and any number of players");
ok(entryPot(900, 10).prizes.join() === "427,256,171" && entryPot(180, 2).prizes.join() === "119,51", "10 Rare players split 427/256/171; with 2 players the empty 3rd place goes to 1st");

let poolsOk = true;
let winnersOk = true;
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
for (let i = 0; i < 20000; i++) {
  const bets = Array.from({ length: rnd(13) }, (_, k) => ({ id: `p${k}`, side: rnd(2) ? "yes" : "no", stake: 1 + rnd(600) }));
  const outcome = (["yes", "no", "void"] as const)[rnd(3)];
  const r = betPool(bets, outcome);
  if (sum(Object.values(r.payouts) as number[]) + r.cut !== sum(bets.map((b) => b.stake))) poolsOk = false;
  for (const b of bets) if ((b.side === outcome || r.refunded) && (r.payouts as any)[b.id] < b.stake) winnersOk = false;
}
ok(poolsOk, "20,000 random betting pools: payouts + cut always equal the bets");
ok(winnersOk, "a right call never pays back less than it cost");
const yesOnly = betPool([{ id: "a", side: "yes", stake: 50 }, { id: "b", side: "yes", stake: 70 }], "no");
ok(yesOnly.refunded && yesOnly.cut === 0 && (yesOnly.payouts as any).b === 70, "if everyone picked the same side, everyone is refunded");
ok(betEstimate("yes", 100, 500, 400) === 158, "100 on YES with 600 YES and 400 NO pays 158");
let duels = true;
for (let s = 0; s <= 1000; s++) {
  const p = duelPot(s);
  if (p.steel + p.foresight + p.cut !== 2 * s) duels = false;
}
ok(duels, "duel pots always add up, for every stake up to 1,000");

// ── Balances ──
const mk = (name: string, gold = 0) => {
  const p = newPlayer(name);
  if (gold) moveGold(p, gold, "dev");
  p.pos = { x: 1, y: 1 };
  return p;
};
const a = mk("Ada");
ok(a.gold === 0 && a.crystals === 500, "new warlords start with 0 Gold and 500 Crystals");
ok(await refuses(() => moveGold(a, -1, "bet")), "Gold can never go below zero");
a.crystals = vaultCap(a) + 400;
ok(addCrystals(a, 50) === 0 && a.crystals === vaultCap(a) + 400, "income over the Vault's cap is lost, but a bigger balance is never cut down");
a.crystals = 2000;
a.buildings.training = 2;
upgradeUnit(a, "infantry");
unlockAbility(a, "bulwark");
unlockAbility(a, "bulwark");
ok(a.crystals === 2000 - 80 - 600 && a.gold === 0, "unit levels and abilities cost Crystals, and a repeated unlock is free");

// ── Gold bounties ──
let seq = 0;
const bounty = (tier: "common" | "rare", expiry: string | null = null) => {
  const id = `B-T${++seq}`;
  db.data.bounties[id] = { id, seq, tier, featured: false, realm: "crownlands", x: 5, y: 5, market: `M${seq}`, eventTicker: "E", question: "Q?", eventTitle: "T", category: "", expiry, createdAt: Date.now(), startsAt: Date.now(), endsAt: Date.now() + 1e6, status: "active", entries: {}, predictions: {}, quote: { bidBps: 4900, askBps: 5100, at: Date.now() } };
  return db.data.bounties[id];
};
const total = (...ps: any[]) => sum(ps.map((p) => p.gold));
const [p1, p2, p3, poor] = [mk("One", 1000), mk("Two", 1000), mk("Three", 1000), mk("Poor")];
const bot = newPlayer("Bot", { bot: true });
const b1 = bounty("rare");
ok((await refuses(() => enter(poor, b1.id))) && !b1.entries[poor.id], "you can't enter a Gold bounty without the Gold, and nothing is left behind");
for (const p of [p1, p2, p3]) enter(p, b1.id);
b1.entries[bot.id] = { ...b1.entries[p1.id], playerId: bot.id, name: "Bot", bot: true, paid: undefined, score: 9999, attacks: 3 };
Object.assign(b1.entries[p1.id], { score: 500, attacks: 3 });
Object.assign(b1.entries[p2.id], { score: 300, attacks: 2 });
devEnd(b1.id);
const house = () => db.data.house?.gold ?? 0;
const want = entryPot(270, 3).prizes;
ok(p1.gold === 910 + want[0] && p2.gold === 910 + want[1] && p3.gold === 910 + want[2] && bot.gold === 0, "the pot goes to the top real players, even when a rival warlord scored highest");
ok(total(p1, p2, p3) + house() === 3000, "no Gold was created or lost: players + the game's 5% still total 3,000");
ok(await refuses(() => devEnd(b1.id)), "a finished bounty can't be ended (and paid) again");
const cap = (p: any, b = b1) => b.results!.ranking.find((r) => r.playerId === p.id)!.stakeCap;
ok(cap(p1) === 350 && cap(p2) === 220 && cap(p3) === 0, "bet limits follow placement; someone who never attacked can't bet");
ok(await refuses(() => predict(p1, b1.id, "yes", 7000, 351)), "a bet over your limit is refused");
ok(await refuses(() => predict(p3, b1.id, "yes", 7000, 1)), "no Gold bet without fighting");
predict(p1, b1.id, "yes", 7000, 200);
predict(p2, b1.id, "no", 6000, 100);
predict(p3, b1.id, "yes", 6000, 0);
ok(await refuses(() => predict(p1, b1.id, "no", 7000, 10)), "one call per question");
const before = p1.gold;
let outcomes: Record<string, "yes" | "no"> = {};
(gemini as any).recentlySettled = async () => [{ contracts: Object.entries(outcomes).map(([instrumentSymbol, resolutionSide]) => ({ instrumentSymbol, resolutionSide })) }];
(gemini as any).activeEvents = async () => [];
(gemini as any).openMarkets = async () => [];
(gemini as any).settlement = async () => null;
outcomes[b1.market] = "yes";
await tick();
ok(b1.status === "resolved" && p1.gold === before + 285, "YES wins: the 200 bet takes the 300 pool less 5% (285)");
ok(total(p1, p2, p3) + house() === 3000, "after the bets settle the total is still 3,000");

const b2 = bounty("rare");
const g = p1.gold;
enter(p1, b2.id);
b2.entries[p1.id].attacks = 1;
devEnd(b2.id);
ok(p1.gold === g && b2.pot!.refunded && cap(p1, b2) === 0, "a Gold bounty with one real player refunds the entry");
const b3 = bounty("rare", new Date(Date.now() - 1000).toISOString());
for (const p of [p1, p2]) (enter(p, b3.id), (b3.entries[p.id].attacks = 1));
devEnd(b3.id);
ok((await refuses(() => predict(p1, b3.id, "yes", 7000, 10))) && !(await refuses(() => predict(p1, b3.id, "yes", 7000, 0))), "Gold bets close when the market expires; free calls stay open");
const b4 = bounty("common");
const c4 = (poor.crystals = 100);
enter(poor, b4.id);
b4.entries[poor.id].attacks = 1;
devEnd(b4.id);
ok(poor.gold === 0 && poor.crystals === c4 + TIERS.common.crystals[0], "Common bounties are free and pay Crystals");

// ── A duel whose market never settles ──
const t0 = total(p1, p2) + house();
for (const p of [p1, p2]) moveGold(p, -100, "duel");
const side = (p: any) => ({ playerId: p.id, name: p.name, bot: false, call: { side: "yes", confBps: 6000, priceBps: 5000, at: 0, salt: "", commit: "" } });
const split = duelPot(100);
moveGold(p1, split.steel, "duel-won");
const duel: any = { id: "D-T", status: "fought", stake: 100, market: "X", challenger: side(p1), rival: side(p2), createdAt: 0 };
settleDuel(duel, "void");
ok(duel.status === "settled" && total(p1, p2) + house() === t0 - split.cut, "an unsettled duel splits its second half instead of locking the Gold");

// ── Gold shop ──
const wallet = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const buyer = mk("Buyer");
buyer.wallet = { address: wallet, kind: "phantom", verified: true, linkedAt: 0 };
const order = { gold: 1000, lamports: lamportsFor(1000, 137.31), usd: 137.31, at: Date.now(), wallet, to: "Treasury" };
ok((order.lamports / 1e9) * 137.31 >= 10, "the SOL quote always covers the Gold's price");
buyer.goldOrders = { n1: order, n2: { ...order } };
const tx = (x: any = {}) => ({ feePayer: wallet, memos: [goldMemo(buyer, "n1")], transfers: [{ from: wallet, to: "Treasury", lamports: order.lamports }], ...x });
checkPayment(buyer, tx(), order, "n1");
ok(
  (await refuses(() => checkPayment(buyer, tx({ transfers: [{ from: wallet, to: "Treasury", lamports: order.lamports - 1 }] }), order, "n1"))) &&
    (await refuses(() => checkPayment(buyer, tx({ transfers: [{ from: wallet, to: wallet, lamports: order.lamports }] }), order, "n1"))) &&
    (await refuses(() => checkPayment(buyer, tx({ memos: [goldMemo(buyer, "n2")] }), order, "n1"))) &&
    (await refuses(() => checkPayment(buyer, tx({ feePayer: "someone" }), order, "n1"))),
  "payments that are short, to another address, for another order or from another wallet are refused",
);
creditGold(buyer, "n1", "SIG1");
ok(buyer.gold === 1000 && (await refuses(() => creditGold(buyer, "n1", "SIG1"))) && (await refuses(() => creditGold(buyer, "n2", "SIG1"))) && buyer.gold === 1000, "each payment is credited once, even for a different order");

// ── Old deposits ──
const old = mk("Old");
old.wallet = { address: wallet, kind: "phantom", verified: true, linkedAt: 0 };
old.vault = { lamports: 2e9 };
let sent = 0;
const slow = { ready: () => new Promise<void>((r) => setTimeout(r, 20)), pay: async (_: string, n: number) => ((sent += n), `S${sent}`) };
const tries = await Promise.allSettled(["aaaaaaaa", "bbbbbbbb", "cccccccc"].map((requestId) => withdrawLegacy(old, { asset: "sol", amount: 2, requestId }, slow)));
ok(sent === 2e9 && old.vault.lamports === 0 && tries.filter((t) => t.status === "fulfilled").length === 1, "three withdrawals at once pay out once (the old double-withdrawal bug)");
await withdrawLegacy(old, { asset: "sol", amount: 2, requestId: "aaaaaaaa" }, slow);
ok(sent === 2e9, "repeating a request never pays again");
old.vault.lamports = 1e9;
await refuses(() => withdrawLegacy(old, { amount: 1, requestId: "dddddddd" }, { ready: async () => { throw new Error("no fee money"); }, pay: async () => "" }));
ok(old.vault.lamports === 1e9, "a withdrawal that can't be sent gives the balance back");
await refuses(() => withdrawLegacy(old, { amount: 1, requestId: "eeeeeeee" }, { ready: async () => {}, pay: async () => { throw new Error("fetch failed"); } }));
ok(old.vault.lamports === 0 && old.legacyClaims!.eeeeeeee.status === "unknown", "if Solana never answers, the money is held, not handed out twice");

// ── Converting an old save ──
const oldSave = (): any => ({
  players: { h: { id: "h", name: "H", gold: 700, crystals: 50, might: 300, funds: { cash: 5, positions: { BTC: { qty: 1, cost: 20 } } }, vault: { lamports: 9 }, colosseum: { mightWon: 5 } }, i: { id: "i", name: "I", gold: 0, crystals: 0 }, b: { id: "b", bot: true, gold: 500, crystals: 0 } },
  duels: { open: { status: "open", stake: 100, challenger: { playerId: "h" } }, fought: { status: "fought", stake: 100, challenger: { playerId: "h" }, rival: { playerId: "i" } } },
  bounties: { x: { status: "revealed", tier: "rare", entries: { h: { playerId: "h" } }, predictions: { h: { playerId: "h", stake: 40 }, b: { playerId: "b", stake: 60 } }, results: { ranking: [{ stakeCap: 350 }] } }, y: { status: "active", tier: "epic", entries: { h: { playerId: "h" } }, predictions: {} } },
  meta: {},
});
const s = oldSave();
migrateEconomy(s);
const h = s.players.h;
ok(h.gold === 0 && h.crystals === 700 + 50 + 300 + 100 + 47 + 40 + 160 && s.players.i.crystals === 47, "an old save: Gold, Might and open stakes all become Crystals");
ok(h.funds.cash === 25 && h.vault.lamports === 9 && !("might" in h) && s.players.b.gold === 0, "deposits are kept, Might is gone, and bots hold no Gold");
const once = JSON.stringify(s);
ok(migrateEconomy(s) === null && JSON.stringify(s) === once, "converting twice changes nothing");

// the real save, when there is one: a copy, never the file itself
const real = path.resolve(".data/devnet/db.json");
if (fs.existsSync(real)) {
  const file = path.join(dir, "copy.json");
  fs.copyFileSync(real, file);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.meta.economy) console.log("  --  .data/devnet/db.json is already converted");
  else {
    const humans = Object.values<any>(data.players).filter((p) => !p.bot);
    const worth = sum(humans.map((p) => p.gold + p.crystals + (p.might ?? 0)));
    const fake = { file, data, flush: () => fs.writeFileSync(file, JSON.stringify(data)) };
    migrateSave(fake);
    ok(humans.every((p) => p.gold === 0) && sum(humans.map((p) => p.crystals)) >= worth && fs.existsSync(file.replace(".json", ".before-gold-crystals.json")), `a copy of your save converts (${humans.length} players) and is backed up first`);
  }
}

ok(GOLD.cutBps === 500, "the game's cut is 5%");
console.log(`\n${passed} passed, ${failed} failed`);
db.flush();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
