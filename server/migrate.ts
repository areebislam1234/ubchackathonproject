// One-time move from Gold + Might + Crystals + SOL Vault + USDC Treasury to Gold and Crystals.
//
// Old Gold was free, so it can't become the Gold players now pay for: old Gold, Might and Crystals all
// become Crystals, 1 for 1, and everyone starts at 0 Gold. Anything still at stake comes back as
// Crystals. Deposited SOL and USDC are untouched and can be withdrawn (server/legacy.ts).
import fs from "node:fs";
import { duelPot, masteryCost } from "../shared/rules.js";
import type { DBShape, Player } from "./db";

export const ECONOMY_VERSION = 2;
/** What each tier charged in old Gold. */
const OLD_ENTRY: Record<string, number> = { common: 40, rare: 90, epic: 160 };

/** Convert the data in place. Returns null when it was already converted. */
export function migrateEconomy(data: DBShape) {
  if ((data.meta.economy ?? 1) >= ECONOMY_VERSION) return null;
  const human = (id?: string) => {
    const p = id ? data.players[id] : undefined;
    return p && !p.bot ? p : null;
  };
  const back = new Map<string, number>();
  const refund = (p: Player | null, n: number) => void (p && n > 0 && back.set(p.id, (back.get(p.id) ?? 0) + n));

  for (const d of Object.values(data.duels ?? {})) {
    if (d.status === "fought" && d.stake > 0) {
      // the fight is already paid; the half waiting on Gemini is shared back
      const half = Math.floor(duelPot(d.stake).foresight / 2);
      refund(human(d.challenger.playerId), half);
      refund(human(d.rival?.playerId), half);
      d.stake = 0;
    } else if (d.status === "open" || d.status === "fighting") {
      refund(human(d.challenger.playerId), d.stake);
      if (d.status === "fighting") refund(human(d.rival?.playerId), d.stake);
      d.status = "cancelled";
      d.stake = 0;
    }
  }
  for (const b of Object.values(data.bounties)) {
    if (b.status === "resolved") continue;
    for (const pr of Object.values(b.predictions)) {
      refund(human(pr.playerId), pr.stake);
      pr.stake = 0; // it stays as a free call
    }
    if (b.status !== "revealed") for (const e of Object.values(b.entries)) refund(human(e.playerId), OLD_ENTRY[b.tier] ?? 0);
    for (const r of b.results?.ranking ?? []) r.stakeCap = 0;
  }

  let players = 0;
  for (const p of Object.values(data.players) as any[]) {
    if (p.bot) {
      p.gold = 0;
      continue;
    }
    let mastery = 0; // stat ranks from before abilities, never refunded on a very old save
    for (const r of Object.values(p.mastery ?? {}) as number[]) for (let i = 1; i <= r; i++) mastery += masteryCost(i);
    p.crystals = Math.floor(p.crystals ?? 0) + Math.floor(p.gold ?? 0) + Math.floor(p.might ?? 0) + mastery + (back.get(p.id) ?? 0);
    p.gold = 0;
    delete p.might;
    delete p.mastery;
    if (p.funds) {
      // simulated coin positions close at what they cost, so the player's deposit is withdrawable
      for (const pos of Object.values(p.funds.positions ?? {}) as any[]) p.funds.cash += pos.cost;
      p.funds.positions = {};
    }
    if (p.colosseum) {
      p.colosseum.goldWon = 0;
      delete p.colosseum.mightWon;
      delete p.colosseum.claims;
    }
    players++;
  }
  // Old stakes were escrowed in the Might token; the next settlement mints the refunds as Crystals.
  const chain = (data as any).onchain;
  if (chain) {
    chain.stakes = {};
    for (const s of Object.values(chain.shadow ?? {}) as any[]) delete s.growth;
  }
  data.meta.economy = ECONOMY_VERSION;
  return { players };
}

/** Run at startup: back up the save beside itself, then convert and write it. */
export function migrateSave(db: { file: string; data: DBShape; flush(): void }) {
  if ((db.data.meta.economy ?? 1) >= ECONOMY_VERSION) return;
  const backup = db.file.replace(/\.json$/, ".before-gold-crystals.json");
  if (fs.existsSync(db.file) && !fs.existsSync(backup)) fs.copyFileSync(db.file, backup);
  const r = migrateEconomy(db.data);
  db.flush();
  if (r?.players) console.log(`economy: converted ${r.players} player(s) to Gold and Crystals (old save kept at ${backup})`);
}
