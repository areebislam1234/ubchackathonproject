// Environment and paths for the server, scripts and local chain.
import path from "node:path";
import dotenv from "dotenv";
import { ROOT, DATA_DIR } from "../shared/paths";

dotenv.config({ path: path.join(ROOT, ".env"), quiet: true } as any);

const num = (v: string | undefined, d: number) => (v && v.trim() !== "" ? Number(v) : d);
const str = (v: string | undefined, d = "") => (v && v.trim() !== "" ? v.trim() : d);

export type NetworkName = "local" | "devnet";
export const NETWORK = str(process.env.NETWORK, "local") as NetworkName;
if (NETWORK !== "local" && NETWORK !== "devnet") throw new Error(`NETWORK must be "local" or "devnet", got "${NETWORK}"`);
export const IS_LOCAL = NETWORK === "local";

export const env = {
  gamePort: num(process.env.GAME_PORT || process.env.PORT, 4000), // hosts like Railway and Render set PORT
  mockGeminiPort: num(process.env.MOCK_GEMINI_PORT, 4100),
  localChainPort: num(process.env.LOCAL_CHAIN_PORT, 8899),
  geminiMode: str(process.env.GEMINI_MODE, "mock") as "mock" | "live",
  quicknodeWebhookSecret: str(process.env.QUICKNODE_WEBHOOK_SECRET),
  publicUrl: str(process.env.PUBLIC_URL, `http://localhost:${num(process.env.GAME_PORT, 4000)}`),
  authorityKey: str(process.env.SOLANA_AUTHORITY_KEY),
  // Bounty pacing. Short locally so a full loop fits in a demo.
  bountyUpcomingSec: num(process.env.BOUNTY_UPCOMING_SECONDS, IS_LOCAL ? 25 : 120),
  bountyActiveSec: num(process.env.BOUNTY_ACTIVE_SECONDS, IS_LOCAL ? 240 : 900),
  bountyTarget: num(process.env.BOUNTY_TARGET, 14),
  bots: str(process.env.BOTS, "on") !== "off",
  // How long after a question is revealed Gold bets are taken.
  betWindowSec: num(process.env.BET_WINDOW_SECONDS, 600),
  // Buying Gold with SOL. GOLD_SHOP=off closes it. GOLD_TREASURY: where payments go (default: the game's wallet).
  goldShop: str(process.env.GOLD_SHOP, "on") !== "off",
  goldTreasury: str(process.env.GOLD_TREASURY),
  // Dev panel (edit Gold, levels, spawn/settle bounties…). It hands out Gold, so it's on for local
  // play but off on a production host unless DEV_TOOLS=on.
  devTools: str(process.env.DEV_TOOLS, process.env.NODE_ENV === "production" ? "off" : "on") !== "off",
  // Intelligence reports from live public data (ESPN, GDELT, World Bank, Open-Meteo, Gemini, QuickNode).
  // INTEL=off uses clearly labelled sample data only.
  intel: str(process.env.INTEL, "on") !== "off",
};

// On the local network the game always talks to the local chain: a devnet URL left in .env (from
// switching NETWORK back to local, or while running the tests) must never be used for local play.
const rpcFromEnv = str(process.env.SOLANA_RPC_URL);
const isLocalUrl = (u: string) => /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(u);
export const solanaRpcUrl = IS_LOCAL ? (rpcFromEnv && isLocalUrl(rpcFromEnv) ? rpcFromEnv : `http://127.0.0.1:${env.localChainPort}`) : rpcFromEnv || "https://api.devnet.solana.com";
export const geminiBaseUrl = str(process.env.GEMINI_BASE_URL, env.geminiMode === "mock" ? `http://127.0.0.1:${env.mockGeminiPort}` : "https://api.gemini.com");
export const gameUrl = `http://127.0.0.1:${env.gamePort}`;
export const networkDataDir = path.join(DATA_DIR, NETWORK);
export const explorerTx = (sig: string) => (IS_LOCAL ? null : `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
export const explorerAddress = (a: string) => (IS_LOCAL ? null : `https://explorer.solana.com/address/${a}?cluster=devnet`);
export { ROOT, DATA_DIR };
