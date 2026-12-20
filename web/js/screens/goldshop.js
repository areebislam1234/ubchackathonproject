// Buy Gold with SOL from your own wallet, see where your Gold went, and withdraw anything left over
// from the old SOL Vault or USDC Treasury.
import { GOLD } from "/shared/rules.js";
import { api } from "../api.js";
import { sfx } from "../audio.js";
import { icon } from "../gfx.js";
import { act, ago, currentSheet, esc, fmt, openSheet, toast } from "../ui.js";
import { signPrepared } from "../wallets.js";

const SOL = 1e9;
const PRESETS = [500, 1000, 2500, 5000];
let data = null;
let timer = null;
let busy = false;
let amount = 1000;
const rid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

const sol = (lamports, d = 4) => (lamports == null ? "–" : (lamports / SOL).toLocaleString("en-US", { maximumFractionDigits: d }));
const dollars = (n) => (n == null ? "–" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "");

export async function openGoldShop(G) {
  await load(G);
  clearInterval(timer);
  timer = setInterval(async () => {
    if (currentSheet() !== "gold") return clearInterval(timer);
    if (busy || document.activeElement?.matches?.("#sheet input")) return;
    await load(G, true);
  }, 10_000);
}

async function load(G, quiet = false) {
  try {
    data = await api("/api/gold");
    if (!quiet || currentSheet() === "gold") render(G);
  } catch (e) {
    if (!quiet) toast(e.message, "bad");
  }
}

const valid = () => Number.isInteger(amount) && amount >= data.min && amount <= data.max;
function costLine() {
  if (!valid()) return `Buy between ${fmt(data.min)} and ${fmt(data.max)} Gold at a time.`;
  const usd = amount / data.perUsd;
  return `${fmt(amount)} Gold = <b>${dollars(usd)}</b>${data.price ? ` ≈ <b>◎ ${sol((usd / data.price.usd) * SOL, 5)}</b>, plus a tiny network fee` : ""}`;
}

function buyCard(d) {
  const w = d.wallet;
  if (!d.open) return `<p class="note">The shop is closed right now.</p>`;
  if (!w || w.kind === "address" || !w.verified) return `<p class="note">Link a wallet first: the in-game wallet (no install), Phantom, MetaMask or another Solana wallet.</p><button class="btn btn-go" id="g-link">Link a wallet</button>`;
  const local = d.network === "local";
  const ingame = w.kind === "ingame";
  return `<p class="note">Paying from <b>${esc(w.label ?? w.kind)}</b> <span class="mono">${esc(short(w.address))}</span> · balance <b>◎ ${sol(d.walletLamports, 3)}</b></p>
    <div class="chips" style="margin:8px 0">${PRESETS.map((n) => `<button class="chip" data-gold="${n}" aria-pressed="${n === amount}">${fmt(n)}</button>`).join("")}</div>
    <div class="row"><input id="g-amt" type="number" min="${d.min}" max="${d.max}" step="100" value="${amount}" aria-label="Gold to buy"><span>Gold</span>
    <button class="btn btn-gold" id="g-buy" ${d.price ? "" : "disabled"}>Buy Gold</button></div>
    <p class="note" id="g-cost">${costLine()}</p>
    <p class="note">${ingame ? "Your in-game wallet signs right here." : `${esc(w.label ?? "Your wallet")} will ask you to approve the payment.${local ? "" : " Make sure it's on <b>Devnet</b>."}`}${d.price ? "" : " Gemini has no SOL price right now, so buying is paused."}</p>
    ${(d.walletLamports ?? 0) < 0.05 * SOL ? `<p class="note">Need test SOL? ${local ? `<button class="linklike" id="g-airdrop">Airdrop 2 SOL</button> · ` : ""}<a href="https://faucet.solana.com" target="_blank" rel="noopener">faucet.solana.com</a> (Devnet).</p>` : ""}`;
}

function legacyCard(l) {
  if (!l.lamports && !l.usdc) return "";
  const row = (asset, label, have) => (have ? `<div class="row"><b>${label}</b><button class="btn btn-small btn-blue" data-legacy="${asset}" data-amount="${have}">Withdraw all</button></div>` : "");
  return `<section class="card" style="margin-top:12px"><h3 style="margin-top:0">${icon("chest", 2)} Your old deposits</h3>
    <p class="note">The SOL Vault and USDC Treasury have closed. What you put in is still yours: withdraw it to your linked wallet.</p>
    ${row("sol", `◎ ${sol(l.lamports, 6)}`, l.lamports / SOL)}${row("usdc", `${dollars(l.usdc / 1e6)} USDC`, l.usdc / 1e6)}</section>`;
}

const KIND = { buy: "Bought", entry: "Bounty entry", prize: "Bounty prize", bet: "Bet placed", "bet-won": "Bet settled", duel: "Duel stake", "duel-won": "Duel winnings", refund: "Refund", dev: "Dev tools" };

function render(G) {
  const d = data;
  const body = openSheet(
    "gold",
    `
    <div class="vault-head">
      <div class="vault-coin">${icon("coin", 6)}</div>
      <div>
        <h2 style="margin:0">Gold</h2>
        <p class="sub" style="margin:2px 0 0">Gold is what you play for: Rare and Epic bounties, bets on their questions, and Colosseum duels. You win it from other players, never from the game, which keeps ${GOLD.cutBps / 100}% of each pot. Troops and upgrades cost Crystals, which you earn by playing.</p>
      </div>
    </div>
    <span class="tag featured">${d.network === "local" ? "Local test chain" : "Solana devnet"} · test SOL, not real money</span>
    <div class="facts" style="grid-template-columns:repeat(3,1fr)">
      <div class="fact big"><b>${icon("coin", 2)} ${fmt(d.gold)}</b><span>Your Gold</span></div>
      <div class="fact big"><b>${fmt(d.perUsd)} = $1</b><span>Fixed price</span></div>
      <div class="fact big"><b>${dollars(d.price?.usd)}</b><span>SOL price${d.price ? ` · ${d.price.source === "dev" ? "dev demo price" : "Gemini, live"}` : ""}</span></div>
    </div>
    <section class="card"><h3 style="margin-top:0">${icon("coin", 2)} Buy Gold</h3>${buyCard(d)}</section>
    ${legacyCard(d.legacy)}
    <h3>Your Gold history</h3>
    ${
      d.ledger.length
        ? `<table class="board"><tbody>${d.ledger
            .slice(0, 15)
            .map((e) => `<tr><td>${esc(KIND[e.kind] ?? e.kind)}${e.ref ? ` <span class="note">${esc(e.ref)}</span>` : ""}</td><td class="num">${e.gold > 0 ? "+" : "−"}${fmt(Math.abs(e.gold))}</td><td>${e.lamports ? `◎ ${sol(e.lamports)} ` : ""}${e.explorer ? `<a href="${esc(e.explorer)}" target="_blank" rel="noopener">tx</a>` : ""}</td><td class="note">${ago(e.at)}</td></tr>`)
            .join("")}</tbody></table>`
        : `<p class="note">Nothing yet.</p>`
    }
    <p class="note">Gold can't be turned back into SOL in this version. Payments go to <span class="mono">${esc(d.treasury ?? "not set up")}</span>${d.treasuryExplorer ? ` · <a href="${esc(d.treasuryExplorer)}" target="_blank" rel="noopener">view on Solana Explorer</a>` : ""} and are checked on-chain before your Gold arrives, once per transaction.</p>`,
  );
  wire(G, body);
}

function wire(G, body) {
  const input = body.querySelector("#g-amt");
  const update = () => {
    body.querySelector("#g-cost").innerHTML = costLine();
    body.querySelector("#g-buy").disabled = !data.price || !valid();
    for (const c of body.querySelectorAll("[data-gold]")) c.setAttribute("aria-pressed", String(Number(c.dataset.gold) === amount));
  };
  input?.addEventListener("input", () => ((amount = Number(input.value)), update()));
  for (const c of body.querySelectorAll("[data-gold]"))
    c.addEventListener("click", () => {
      amount = Number(c.dataset.gold);
      input.value = amount;
      sfx("click");
      update();
    });
  const run = (sel, fn) =>
    body.querySelector(sel)?.addEventListener("click", (e) =>
      act(e.currentTarget, async () => {
        busy = true;
        try {
          await fn();
        } finally {
          busy = false;
        }
      }),
    );
  body.querySelector("#g-link")?.addEventListener("click", () => G.openProfile?.());
  run("#g-airdrop", async () => {
    await api("/api/gold/airdrop", { body: {} });
    toast("2 test SOL landed in your wallet.", "good");
    await load(G);
  });
  run("#g-buy", async () => {
    const prep = await api("/api/gold/prepare", { body: { gold: amount } });
    toast(data.wallet.kind === "ingame" ? "Signing with your in-game wallet…" : `Approve ◎ ${sol(prep.lamports, 5)} in ${data.wallet.label ?? "your wallet"}…`);
    const signed = await signPrepared(G.me.id, data.wallet, prep);
    toast("Waiting for Solana to confirm…");
    data = await api("/api/gold/submit", { body: { nonce: prep.nonce, ...signed } });
    sfx("coin");
    toast(`+${fmt(prep.gold)} Gold`, "gold");
    render(G);
    await G.refreshMe();
  });
  for (const b of body.querySelectorAll("[data-legacy]"))
    b.addEventListener("click", (e) =>
      act(e.currentTarget, async () => {
        busy = true;
        try {
          await api("/api/legacy/withdraw", { body: { asset: b.dataset.legacy, amount: Number(b.dataset.amount), requestId: rid() } });
          toast("Sent back to your wallet.", "good");
        } finally {
          busy = false;
          await load(G);
        }
      }),
    );
}
