// The Gold shop: buy Gold with (devnet) SOL from your own wallet.
//
// Prepare: the server quotes the SOL for an amount of Gold at Gemini's live price and builds a
// transfer with a memo naming the purchase. Your wallet signs it. Submit: the game reads the
// transaction, waits for Solana to confirm it, then credits the quoted Gold, once per transaction.
// Gold can't be turned back into SOL in this version.
import crypto from "node:crypto";
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { getAddMemoInstruction, LEGACY_MEMO_PROGRAM_ADDRESS_V3 } from "@solana-program/memo";
import { GOLD } from "../shared/rules.js";
import { IS_LOCAL, NETWORK, env, explorerAddress, explorerTx } from "./config";
import { db, feed, type GoldOrder, type Player } from "./db";
import { GameError, houseSold, moveGold } from "./players";
import { solPrice } from "./price";
import { legacyView } from "./legacy";
import { confirm, loadAuthority, rpc } from "./chain/solana";

const LAMPORTS = 1_000_000_000;
const SYSTEM = "11111111111111111111111111111111";
const MEMO_PROGRAMS = new Set([LEGACY_MEMO_PROGRAM_ADDRESS_V3 as string, "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH"]);
/** A signed transfer lands within a couple of minutes or never; keep its quote long enough to recover it. */
const ORDER_MS = 24 * 3600_000;

const ordersOf = (p: Player) => (p.goldOrders ??= {});
const credited = () => (db.data.goldSigs ??= {});
export const goldMemo = (p: Player, nonce: string) => `stakeclash:v1:gold:${p.id}:${nonce}`;

/** SOL (in lamports) for an amount of Gold, rounded up so the Gold is always fully paid for. */
export const lamportsFor = (gold: number, solUsd: number) => Math.ceil((gold / GOLD.perUsd / solUsd) * LAMPORTS);

/** Where payments go: GOLD_TREASURY when set, otherwise the game's own wallet. */
async function treasury() {
  if (env.goldTreasury) return env.goldTreasury;
  const a = await loadAuthority();
  if (!a) throw new GameError("The game has no wallet on this network yet. Run `npm run setup-solana` first.", 503);
  return a.address as string;
}

function signerWallet(p: Player) {
  const w = p.wallet;
  if (!w || w.kind === "address" || w.verified === false) throw new GameError("Link a wallet you can sign with first (Profile → Solana wallet): the in-game wallet, Phantom, MetaMask or another Solana wallet.");
  return w.address;
}

/** Quote an amount of Gold and build the unsigned payment for the player's wallet to sign. */
export async function prepareGold(p: Player, goldIn: unknown) {
  if (!env.goldShop) throw new GameError("The Gold shop is closed right now.", 503);
  const from = signerWallet(p);
  const gold = Number(goldIn);
  if (!Number.isInteger(gold) || gold < GOLD.minBuy || gold > GOLD.maxBuy) throw new GameError(`Buy between ${GOLD.minBuy} and ${GOLD.maxBuy} Gold at a time.`);
  const price = await solPrice();
  if (!price) throw new GameError("No SOL price from Gemini right now, so the shop is paused for a moment.", 503);
  const lamports = lamportsFor(gold, price.usd);
  const to = await treasury();
  const nonce = crypto.randomBytes(6).toString("hex");
  const { value: bh } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const payer = createNoopSigner(address(from));
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(from), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
    (m) => appendTransactionMessageInstructions([getTransferSolInstruction({ source: payer, destination: address(to), amount: BigInt(lamports) }), getAddMemoInstruction({ memo: goldMemo(p, nonce) }, { programAddress: LEGACY_MEMO_PROGRAM_ADDRESS_V3 })], m),
  );
  const tx = getBase64EncodedWireTransaction(compileTransaction(msg));
  const orders = ordersOf(p);
  for (const [k, x] of Object.entries(orders)) if (Date.now() - x.at > ORDER_MS) delete orders[k];
  orders[nonce] = { gold, lamports, usd: price.usd, at: Date.now(), wallet: from, to };
  db.save();
  return { tx, nonce, gold, lamports, price: price.usd, to, from, chain: IS_LOCAL ? "solana:localnet" : "solana:devnet", network: NETWORK };
}

/** What a payment transaction actually does: the SOL it moves, its memos and who pays. */
export function readTransfer(bytes: Uint8Array) {
  const decoded = getTransactionDecoder().decode(bytes);
  const msg: any = getCompiledTransactionMessageDecoder().decode(decoded.messageBytes);
  const keys: string[] = msg.staticAccounts.map(String);
  const transfers: { from: string; to: string; lamports: number }[] = [];
  const memos: string[] = [];
  for (const ix of msg.instructions) {
    const program = keys[ix.programAddressIndex];
    const data: Uint8Array = ix.data ?? new Uint8Array();
    const accts: number[] = ix.accountIndices ?? [];
    if (program === SYSTEM && data.length >= 12 && data[0] === 2 && data[1] === 0 && data[2] === 0 && data[3] === 0) {
      const lamports = Number(new DataView(data.buffer, data.byteOffset + 4, 8).getBigUint64(0, true));
      transfers.push({ from: keys[accts[0]], to: keys[accts[1]], lamports });
    } else if (MEMO_PROGRAMS.has(program)) memos.push(new TextDecoder().decode(data));
  }
  return { decoded, transfers, memos, feePayer: keys[0] };
}

/** Throws unless the transaction is this purchase: right payer, right memo, paid in full to the treasury. */
export function checkPayment(p: Player, t: Pick<ReturnType<typeof readTransfer>, "transfers" | "memos" | "feePayer">, order: GoldOrder, nonce: string) {
  if (t.feePayer !== order.wallet) throw new GameError("That transaction was signed by a different wallet than the one linked to your warlord.");
  if (!t.memos.includes(goldMemo(p, nonce))) throw new GameError("That transaction isn't the purchase the game prepared.");
  const paid = t.transfers.filter((x) => x.from === order.wallet && x.to === order.to).reduce((s, x) => s + x.lamports, 0);
  if (paid < order.lamports) throw new GameError("That transaction doesn't pay the quoted amount.");
}

/** Credit a confirmed payment. No awaits: the checks and the change happen together, so it runs once. */
export function creditGold(p: Player, nonce: string, signature: string) {
  const order = ordersOf(p)[nonce];
  if (!order || credited()[signature]) throw new GameError("That purchase was already credited.");
  credited()[signature] = p.id;
  delete ordersOf(p)[nonce];
  moveGold(p, order.gold, "buy", { lamports: order.lamports, usd: order.usd, signature, nonce });
  houseSold(order.gold);
  feed({ kind: "economy", text: `${p.name} bought ${order.gold} Gold`, player: p.id, signature });
  db.save();
}

/**
 * Finish a purchase from either the signed transaction (the game sends it) or the signature of one
 * the wallet already sent. The payment is checked against the quote and the chain before crediting.
 */
export async function submitGold(p: Player, body: { nonce?: unknown; tx?: unknown; signature?: unknown }) {
  const nonce = String(body.nonce ?? "");
  const order = Object.hasOwn(ordersOf(p), nonce) ? ordersOf(p)[nonce] : null;
  if (!order) throw new GameError("That purchase has expired or was already credited. Start a new one.");
  let signature: string;
  let checked = false;
  if (typeof body.tx === "string" && body.tx) {
    const t = readTransfer(Uint8Array.from(Buffer.from(body.tx, "base64")));
    checkPayment(p, t, order, nonce);
    checked = true;
    signature = getSignatureFromTransaction(t.decoded as any);
    try {
      await rpc.sendTransaction(body.tx as any, { encoding: "base64", preflightCommitment: "confirmed" }).send();
    } catch (e) {
      // a retry of a payment that already landed is fine: the confirmation below settles it
      const { value } = await rpc.getSignatureStatuses([signature as any]).send();
      if (!value[0]) {
        const m = (e as Error).message;
        throw new GameError(/insufficient|0x1\b|debit an account/i.test(m) ? "Your wallet doesn't have enough SOL for that purchase and its fee." : `Solana refused the payment: ${m.slice(0, 160)}`);
      }
    }
  } else if (typeof body.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(body.signature)) signature = body.signature;
  else throw new GameError("Missing the signed payment.");

  let landed: boolean;
  try {
    landed = await confirm(signature, 90_000);
  } catch (e) {
    throw new GameError(`The payment failed on-chain: ${(e as Error).message.slice(0, 120)}`);
  }
  if (!landed) throw new GameError("The payment hasn't confirmed yet. Try again in a moment.");
  if (!checked) {
    const r: any = await rpc.getTransaction(signature as any, { encoding: "base64", maxSupportedTransactionVersion: 0, commitment: "confirmed" } as any).send();
    const raw = Array.isArray(r?.transaction) ? r.transaction[0] : null;
    if (!raw) throw new GameError("Couldn't read the payment back from the chain yet. Try again in a moment.");
    if (r.meta?.err) throw new GameError("The payment failed on-chain.");
    checkPayment(p, readTransfer(Uint8Array.from(Buffer.from(raw, "base64"))), order, nonce);
  }
  creditGold(p, nonce, signature);
  return shopView(p);
}

/** The Stream saw a purchase memo: mark it, or finish it if the player's browser never came back. */
export function applyGoldMemo(parts: string[], signature: string) {
  const [playerId, nonce] = parts;
  const p = db.data.players[playerId];
  if (!p) return;
  const done = p.goldLedger?.find((e) => e.signature === signature);
  if (done) done.streamed = true;
  else if (nonce && Object.hasOwn(ordersOf(p), nonce)) void submitGold(p, { nonce, signature }).catch(() => {});
}

// ── Faucet (local chain; devnet when the RPC allows it) ───────────────
export async function airdrop(p: Player) {
  const to = signerWallet(p);
  try {
    const sig = await rpc.requestAirdrop(address(to), BigInt(2 * LAMPORTS) as any, { commitment: "confirmed" }).send();
    await confirm(sig as string, 60_000);
    return { ok: true, sol: 2, signature: sig };
  } catch (e) {
    throw new GameError(IS_LOCAL ? `Airdrop failed: ${(e as Error).message.slice(0, 120)}` : "This RPC endpoint doesn't hand out devnet SOL. Get some at faucet.solana.com, or switch Phantom to Devnet and use its faucet.", 503);
  }
}

// ── View ──────────────────────────────────────────────────────────────
export async function shopView(p: Player) {
  const price = await solPrice();
  const to = env.goldTreasury || (await loadAuthority({ create: false }))?.address || null;
  let walletLamports: number | null = null;
  if (p.wallet?.address) {
    try {
      walletLamports = Number((await rpc.getBalance(address(p.wallet.address), { commitment: "confirmed" }).send()).value);
    } catch {
      walletLamports = null;
    }
  }
  return {
    open: env.goldShop,
    network: NETWORK,
    treasury: to,
    treasuryExplorer: to ? explorerAddress(to) : null,
    wallet: p.wallet ? { address: p.wallet.address, kind: p.wallet.kind, label: p.wallet.label ?? null, verified: p.wallet.kind === "address" ? false : (p.wallet.verified ?? true) } : null,
    walletLamports,
    gold: p.gold,
    price,
    perUsd: GOLD.perUsd,
    min: GOLD.minBuy,
    max: GOLD.maxBuy,
    ledger: (p.goldLedger ?? []).slice(-40).reverse().map((e) => ({ ...e, explorer: e.signature ? explorerTx(e.signature) : null })),
    legacy: legacyView(p),
  };
}
