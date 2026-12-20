// Withdraw-only access to money players deposited before Gold was bought with a wallet: SOL from the
// old SOL Vault and USDC from the old Treasury. Nothing new can be deposited, and nothing accrues.
import { address } from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { getAddMemoInstruction, LEGACY_MEMO_PROGRAM_ADDRESS_V3 } from "@solana-program/memo";
import { db, feed, type LegacyWithdrawal, type Player } from "./db";
import { GameError } from "./players";
import { confirm, loadAuthority, rpc, send } from "./chain/solana";
import { sendUsdc } from "./chain/usdc";

const LAMPORTS = 1_000_000_000;
const MICRO = 1_000_000;
/** The game's account always keeps this much SOL for network fees and rent. */
const RESERVE = 10_000_000;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export const legacyView = (p: Player) => ({ lamports: p.vault?.lamports ?? 0, usdc: p.funds?.cash ?? 0 });

function verifiedWallet(p: Player) {
  const w = p.wallet;
  if (!w || w.kind === "address" || w.verified === false) throw new GameError("Withdrawals go only to a wallet you've proven is yours. Link one in Profile → Solana wallet.");
  return w.address;
}

/** The node refused the transaction before it reached the network: nothing was sent. */
const refused = (e: unknown) => /simulation|preflight|insufficient|not enough/i.test((e as Error)?.message ?? "");

export type Sender = {
  /** Throws when the transfer can't go through yet. Nothing has been sent at this point. */
  ready(amount: number): Promise<void>;
  /** Sends and resolves with the signature. */
  pay(to: string, amount: number): Promise<string>;
};

const solSender = (p: Player): Sender => ({
  async ready(amount) {
    const a = await loadAuthority();
    if (!a) throw new GameError("The game has no wallet on this network yet.", 503);
    const held = Number((await rpc.getBalance(a.address, { commitment: "confirmed" }).send()).value);
    if (held - amount < RESERVE) throw new GameError(`The game's wallet (${a.address}) is short of SOL for network fees. Send it about 0.1 devnet SOL, then withdraw again. Your SOL is safe.`, 503);
  },
  async pay(to, amount) {
    const a = (await loadAuthority())!;
    return send([getTransferSolInstruction({ source: a, destination: address(to), amount: BigInt(amount) }), getAddMemoInstruction({ memo: `stakeclash:v1:vault-out:${p.id}` }, { programAddress: LEGACY_MEMO_PROGRAM_ADDRESS_V3 })]);
  },
});
const usdcSender = (p: Player): Sender => ({ ready: async () => {}, pay: (to, amount) => sendUsdc(to, amount, `withdraw:${p.id}`) });

/**
 * Pay out an old balance. The amount leaves the balance before anything is awaited, so two requests
 * at the same moment can never spend it twice, and a repeated request id gets the first answer.
 * It goes back only when the transfer certainly failed. `sender` is replaced in tests.
 */
export async function withdrawLegacy(p: Player, body: { asset?: unknown; amount?: unknown; requestId?: unknown }, sender?: Sender) {
  const rid = typeof body.requestId === "string" && REQUEST_ID.test(body.requestId) ? body.requestId : null;
  if (!rid) throw new GameError("Missing request id.");
  const asset = body.asset === "usdc" ? "usdc" : "sol";
  const claims = (p.legacyClaims ??= {});
  if (Object.hasOwn(claims, rid)) return { withdrawal: claims[rid], legacy: legacyView(p) };
  const to = verifiedWallet(p);
  const unit = asset === "sol" ? LAMPORTS : MICRO;
  const have = asset === "sol" ? legacyView(p).lamports : legacyView(p).usdc;
  const amount = Math.round(Number(body.amount) * unit);
  if (!(amount > 0)) throw new GameError("Enter how much to withdraw.");
  if (amount > have) throw new GameError(`You have ${(have / unit).toFixed(4)} ${asset.toUpperCase()} left here.`);

  const move = (n: number) => {
    if (asset === "sol") p.vault!.lamports += n;
    else p.funds!.cash += n;
  };
  move(-amount);
  const entry: LegacyWithdrawal = (claims[rid] = { at: Date.now(), asset, amount, status: "sending" });
  db.save();
  const giveBack = (e: unknown) => {
    move(amount);
    entry.status = "failed";
    entry.error = (e as Error).message.slice(0, 160);
    db.save();
    return e instanceof GameError ? e : new GameError(`The withdrawal didn't go through, so your balance is unchanged: ${entry.error}`);
  };
  const s = sender ?? (asset === "sol" ? solSender(p) : usdcSender(p));
  try {
    await s.ready(amount);
  } catch (e) {
    throw giveBack(e);
  }
  try {
    entry.signature = await s.pay(to, amount);
  } catch (e) {
    if (refused(e)) throw giveBack(e);
    // it may still land: never hand the money back while it could also arrive
    entry.status = "unknown";
    entry.error = (e as Error).message.slice(0, 160);
    db.save();
    throw new GameError("Solana didn't answer, so this withdrawal is on hold until it's checked. It won't be paid twice.", 503);
  }
  entry.status = "sent";
  db.save();
  if (!sender) {
    try {
      if (await confirm(entry.signature)) entry.status = "confirmed";
    } catch (e) {
      if (/^transaction failed/.test((e as Error).message)) throw giveBack(e);
    }
  }
  feed({ kind: "economy", text: `${p.name} withdrew an old ${asset.toUpperCase()} deposit`, player: p.id, signature: entry.signature });
  db.save();
  return { withdrawal: entry, legacy: legacyView(p) };
}

/** USDC sent to an old deposit link: there's no Treasury to credit, so keep a record to return it. */
export function noteStrayUsdc(d: { signature: string; from: string; usdc: number }) {
  const book = (db.data.deposits ??= { refs: {}, unclaimed: [] });
  if (book.unclaimed.some((x) => x.signature === d.signature)) return;
  book.unclaimed.push({ ...d, at: Date.now() });
  db.save();
}
