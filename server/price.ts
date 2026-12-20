// SOL/USD, from Gemini's public ticker. Dev tools can pin a demo price.
import { getJson } from "./intel/http";

export type Price = { usd: number; at: number; source: "gemini" | "dev" };
let devPrice: number | null = null;
let last: Price | null = null;

/** The live price, or null when Gemini can't give one. Gold is never priced on a stale quote. */
export async function solPrice(): Promise<Price | null> {
  if (devPrice !== null) return (last = { usd: devPrice, at: Date.now(), source: "dev" });
  try {
    const t: any = await getJson("https://api.gemini.com/v2/ticker/solusd", { ttlMs: 5000, timeoutMs: 6000 });
    const bid = Number(t.bid);
    const ask = Number(t.ask);
    const usd = bid > 0 && ask > 0 ? (bid + ask) / 2 : Number(t.close);
    if (usd > 0) return (last = { usd, at: Date.now(), source: "gemini" });
  } catch {
    /* fall through to a very recent price */
  }
  return last?.source === "gemini" && Date.now() - last.at < 60_000 ? last : null;
}

/** Dev tools: set a demo price (USD), nudge it by a percentage, or go back to Gemini's live price. */
export async function devSetPrice(body: { usd?: unknown; pct?: unknown; live?: unknown }) {
  if (body.live) devPrice = null;
  else if (body.usd !== undefined) devPrice = Math.max(0.01, Number(body.usd) || 0);
  else if (body.pct !== undefined) {
    const base = devPrice ?? (await solPrice())?.usd ?? 150;
    devPrice = Math.max(0.01, Math.round(base * (1 + Number(body.pct) / 100) * 100) / 100);
  }
  return solPrice();
}
