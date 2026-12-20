// Game rules shared by the server (authoritative) and the browser (previews).

// ── Army ──────────────────────────────────────────────────────────────
export const UNITS = {
  infantry: { name: "Spearmen", role: "Light Guardians. Cheap frontline that shields the troops behind and stops Raiders.", hp: 110, dmg: 12, range: 1.3, speed: 1.0, cooldown: 10, housing: 1, cost: 10, unlock: 1 },
  archer: { name: "Archers", role: "Rangers. Shoot from behind the line, pierce Guardian armour, punish exposed troops.", hp: 65, dmg: 11, range: 6, speed: 1.0, cooldown: 12, housing: 1, cost: 14, unlock: 1 },
  tank: { name: "Shieldguards", role: "Heavy Guardians. Absorb a third of the damage aimed at troops behind them and crush Raiders.", hp: 320, dmg: 9, range: 1.3, speed: 0.65, cooldown: 11, housing: 3, cost: 35, unlock: 2 },
  cavalry: { name: "Riders", role: "Raiders. Strike first and dive at Rangers, Artillery and Support; from a wing lane they slip past Guardians.", hp: 150, dmg: 17, range: 1.4, speed: 1.9, cooldown: 10, housing: 2, cost: 25, unlock: 3 },
  siege: { name: "Siege", role: "Artillery. Bombard the biggest stack and splash its neighbours; deadly to clustered formations and bosses.", hp: 120, dmg: 38, range: 8, speed: 0.5, cooldown: 26, housing: 4, cost: 45, unlock: 4, splash: 1.6 },
  support: { name: "Chaplains", role: "Heal the most wounded troops nearby and steady them. Fragile: keep them protected.", hp: 80, dmg: 4, range: 5, speed: 0.9, cooldown: 14, housing: 2, cost: 30, unlock: 2 },
};
export const UNIT_KEYS = Object.keys(UNITS);
// ── Strategic combat (engine 2) ───────────────────────────────────────
// Battles are fought between two 3x3 formations of unit stacks, in rounds, with integer math only,
// so the same rules can run inside a Solana program. Slot i = row * 3 + lane; row 0 is the frontline.
export const CLASSES = {
  guardian: { name: "Guardians", role: "Hold the front. Absorb part of the damage aimed at allies behind them in their lane.", strong: ["raider"], weak: ["ranger", "artillery"] },
  raider: { name: "Raiders", role: "Strike first and dive past the frontline to reach Rangers, Artillery and Support. From a wing lane they slip past half of the Guardians' protection.", strong: ["ranger", "artillery", "support"], weak: ["guardian"] },
  ranger: { name: "Rangers", role: "Shoot from behind the line. Pierce Guardian armour and punish exposed troops.", strong: ["guardian"], weak: ["raider"] },
  artillery: { name: "Artillery", role: "Bombard the biggest enemy stack and splash its neighbours. Punishes clustered formations.", strong: ["guardian"], weak: ["raider"] },
  support: { name: "Support", role: "Heal the most wounded slot nearby and reduce damage to allies around them.", strong: [], weak: ["raider"] },
};
/** Each unit's class and its round-based stats (per unit: HP, damage per round, healing per round). */
export const UNIT_CLASS = { infantry: "guardian", tank: "guardian", cavalry: "raider", archer: "ranger", siege: "artillery", support: "support" };
export const COMBAT_STATS = {
  infantry: { hp: 100, atk: 18, intercept: 1500 },
  tank: { hp: 420, atk: 36, intercept: 3500 },
  cavalry: { hp: 140, atk: 36 },
  archer: { hp: 60, atk: 26 },
  siege: { hp: 220, atk: 80, splash: 5000 },
  support: { hp: 120, atk: 8, heal: 25 },
  tower: { hp: 260, atk: 60 },
};
/** Damage multipliers by class, in basis points (10000 = no change). Bonuses only: never a sure win. */
export const CLASS_COUNTERS = {
  guardian: { raider: 20000 },
  raider: { ranger: 15000, artillery: 18000, support: 15000, guardian: 7000 },
  ranger: { guardian: 13500 },
  artillery: {},
  support: {},
  tower: { raider: 12000 },
  boss: {},
};
export const COMBAT = {
  rounds: 16,
  roll: [7000, 13000], // each hit is 70%..130% of its base
  exposedBps: 2500, // mid/back slots with no living frontline ally in their lane take +25%
  rangerExposedBps: 2000, // Rangers add +20% more against exposed targets
  clusterBpsPer10: 1200, // Artillery: +12% per 10 units in the target stack...
  clusterMaxBps: 6000, // ...up to +60%
  auraBps: 1000, // Support: -10% damage taken for allies in their lane and the lanes beside it
  bossCounterBps: 15000, // Siege and Shieldguards hit bosses harder
};
export const ORDERS = {
  aggressive: { name: "Aggressive", desc: "+15% damage dealt, but +20% damage taken.", dmg: 1500, taken: 2000 },
  defensive: { name: "Defensive", desc: "-20% damage taken, but -10% damage dealt.", dmg: -1000, taken: -2000 },
  focus: { name: "Focus Fire", desc: "Every slot attacks the weakest enemy slot, +5% damage against it. Risks overkill and ignores class targeting.", focusBps: 500 },
  hold: { name: "Hold Position", desc: "Guardians intercept 15% more and Rangers shoot before Raiders move, but Guardians and Raiders don't strike in the first round.", interceptBps: 1500 },
  flank: { name: "Flank", desc: "Raiders always hunt exposed slots with +15% damage against them; everyone else deals -10%.", flankBps: 1500, othersBps: -1000 },
};
export const ORDER_KEYS = Object.keys(ORDERS);

/**
 * Formation presets. Each lists, per slot (front row first, lanes left/centre/right), which classes
 * belong there in order of preference; auto-fill spreads the army's units over matching slots.
 */
export const PRESETS = {
  shieldwall: { name: "Shield Wall", desc: "Guardians across the whole front, Rangers and Support safe behind. Hard to break, slow to kill.", order: "hold", slots: [["guardian"], ["guardian"], ["guardian"], ["raider", "support"], ["artillery", "support"], ["raider", "support"], ["ranger"], ["ranger", "artillery"], ["ranger"]] },
  flanking: { name: "Flanking", desc: "Raiders on both wings dive at the enemy backline while a thin centre holds.", order: "flank", slots: [["raider"], ["guardian"], ["raider"], ["raider"], ["support", "guardian"], ["raider"], ["ranger"], ["artillery", "ranger"], ["ranger"]] },
  ranged: { name: "Ranged", desc: "A deep backline of Rangers and Artillery behind a light screen. Deadly if the front holds.", order: "focus", slots: [["guardian"], ["guardian"], ["guardian"], ["ranger"], ["support"], ["ranger"], ["artillery", "ranger"], ["artillery", "ranger"], ["artillery", "ranger"]] },
  assault: { name: "Assault", desc: "Everything stacked through the centre for one crushing push.", order: "aggressive", slots: [["raider", "guardian"], ["guardian"], ["raider", "guardian"], ["guardian", "raider"], ["raider"], ["guardian", "raider"], ["support"], ["artillery"], ["ranger"]] },
};
export const PRESET_KEYS = Object.keys(PRESETS);
const HOME_ROW = { guardian: 0, raider: 1, support: 1, ranger: 2, artillery: 2 };
const FILL_ORDER = ["tank", "infantry", "cavalry", "siege", "archer", "support"];

/**
 * Build a formation from an army and a preset: every unit placed, matching classes to slots.
 * @param {Record<string, number>} army
 * @param {string} [presetKey]
 * @param {string | null} [order]
 * @returns {{ slots: ({ unit: string, n: number } | null)[], order: string, preset: string, manual?: boolean }}
 */
export function autoFormation(army, presetKey = "shieldwall", order = null) {
  const preset = PRESETS[presetKey] ?? PRESETS.shieldwall;
  const slots = Array(9).fill(null);
  const left = Object.fromEntries(UNIT_KEYS.map((k) => [k, Math.max(0, Math.floor(army?.[k] ?? 0))]));
  // heavy Guardians claim the front before light ones; Artillery claims the back before Rangers
  for (const k of FILL_ORDER) {
    if (!left[k]) continue;
    const cls = UNIT_CLASS[k];
    // the free slots that want this class, best preference first
    let want = [];
    for (let rank = 0; rank < 3 && !want.length; rank++) want = preset.slots.map((c, i) => (c[rank] === cls && !slots[i] ? i : -1)).filter((i) => i >= 0);
    // no preferred slot left: the free slots in the rows this class belongs in (front for Guardians,
    // back for Rangers and Artillery), centre lane first
    if (!want.length)
      want = slots
        .map((s, i) => (s ? -1 : i))
        .filter((i) => i >= 0)
        .sort((x, y) => Math.abs(Math.floor(x / 3) - HOME_ROW[cls]) - Math.abs(Math.floor(y / 3) - HOME_ROW[cls]) || Math.abs((x % 3) - 1) - Math.abs((y % 3) - 1) || x - y)
        .slice(0, 1);
    if (!want.length) {
      // every slot is taken: join an existing stack of the same type
      const same = slots.findIndex((s) => s && s.unit === k);
      if (same >= 0) slots[same].n += left[k];
      left[k] = 0;
      continue;
    }
    const each = Math.floor(left[k] / want.length);
    let extra = left[k] - each * want.length;
    for (const i of want) {
      const n = each + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      if (n > 0) slots[i] = { unit: k, n };
    }
    left[k] = 0;
  }
  return { slots, order: order ?? preset.order, preset: presetKey };
}

/** Check a formation against what the player owns. Returns a clean copy or throws a readable error. */
export function validFormation(f, army) {
  if (!f || !Array.isArray(f.slots) || f.slots.length !== 9) throw new Error("A formation has 9 slots.");
  const used = {};
  const slots = f.slots.map((s) => {
    if (!s) return null;
    const n = Math.floor(Number(s.n));
    if (!UNITS[s.unit] || !(n > 0)) return null;
    used[s.unit] = (used[s.unit] ?? 0) + n;
    return { unit: s.unit, n };
  });
  for (const [k, n] of Object.entries(used)) if (n > (army?.[k] ?? 0)) throw new Error(`You placed ${n} ${UNITS[k].name} but have ${army?.[k] ?? 0}.`);
  if (!slots.some(Boolean)) throw new Error("Place at least one unit.");
  const order = ORDERS[f.order] ? f.order : "hold";
  return { slots, order, preset: PRESETS[f.preset] ? f.preset : null };
}
/** The army a formation fields (unit -> count). */
export const formationArmy = (f) => (f?.slots ?? []).reduce((a, s) => (s ? ((a[s.unit] = (a[s.unit] ?? 0) + s.n), a) : a), {});
/** Damage multipliers: attacker → target. */
export const COUNTERS = {
  infantry: { cavalry: 1.7 },
  archer: { infantry: 1.5, tank: 0.5, boss: 0.8 },
  cavalry: { archer: 1.8, siege: 1.8 },
  siege: { tank: 2.2, tower: 2.5, boss: 1.6 },
  tank: { boss: 1.5 },
  tower: { cavalry: 1.2 },
  boss: {},
};
export const TOWER = { hp: 260, dmg: 13, range: 7, cooldown: 13 };
export const unitMult = (level) => 1 + 0.12 * (Math.max(1, level) - 1);

// ── Fortress ──────────────────────────────────────────────────────────
export const BUILDINGS = {
  keep: { name: "Keep", desc: "Your fortress. Other buildings can rise at most one level above it. Raising it costs the most Crystals.", max: 5 },
  barracks: { name: "Barracks", desc: "Unlocks unit types and sets how big your army can be.", max: 5 },
  training: { name: "Training Grounds", desc: "Sets the highest level your units can train to. Each unit level adds 12% HP and damage.", max: 5 },
  vault: { name: "Vault", desc: "Stores Crystals. Crystals earned above its capacity are lost. Gold has no limit.", max: 5 },
  towers: { name: "Watchtowers", desc: "Archer towers that defend you when rivals attack you inside a bounty.", max: 5 },
  trophy: { name: "Trophy Room", desc: "Badges, bounty placements and the collectibles minted to your Solana wallet.", max: 1 },
};
export function upgradeCost(building, level) {
  // cost to go from `level` to `level + 1`
  switch (building) {
    case "keep":
      return { crystals: 300 * level };
    case "barracks":
      return { crystals: 150 * level };
    case "training":
      return { crystals: 180 * level };
    case "vault":
      return { crystals: 120 * level };
    case "towers":
      return { crystals: 160 * level };
    default:
      return null;
  }
}
export const armyCapacity = (barracks) => 12 + 6 * (barracks - 1);
export const vaultCapacity = (vault) => 1500 + 1000 * (vault - 1);
export const unitUpgradeCost = (unit, level) => UNITS[unit].cost * 8 * level;
export const unlockedUnits = (barracks) => UNIT_KEYS.filter((k) => UNITS[k].unlock <= barracks);
export const housingOf = (army) => UNIT_KEYS.reduce((s, k) => s + (army[k] ?? 0) * UNITS[k].housing, 0);

export const START = {
  gold: 0, // Gold is only ever bought or won from other players
  crystals: 500,
  buildings: { keep: 1, barracks: 1, training: 1, vault: 1, towers: 1, trophy: 1 },
  army: { infantry: 6, archer: 4, tank: 0, cavalry: 0, siege: 0, support: 0 },
  unitLevels: { infantry: 1, archer: 1, tank: 1, cavalry: 1, siege: 1, support: 1 },
};

// ── Bounties ──────────────────────────────────────────────────────────
// Placement index: 0 = 1st, 1 = 2nd, 2 = 3rd, 3 = everyone else.
// Common bounties are free and pay Crystals. Rare and Epic cost Gold: their prizes are the entry
// fees real players put in (entryPot), and `stake` is the most each place may bet on the question.
export const TIERS = {
  common: { name: "Common", entry: 0, maxPlayers: 8, minKeep: 1, crystals: [220, 130, 80, 30], stake: [0, 0, 0, 0], trophies: [30, 20, 10, 3], guardian: 1 },
  rare: { name: "Rare", entry: 90, maxPlayers: 10, minKeep: 1, crystals: [0, 0, 0, 0], stake: [350, 220, 140, 70], trophies: [45, 30, 15, 4], guardian: 2 },
  epic: { name: "Epic", entry: 160, maxPlayers: 12, minKeep: 2, crystals: [0, 0, 0, 0], stake: [600, 360, 240, 120], trophies: [70, 45, 25, 6], guardian: 3 },
};
/** Crystals for destroying the whole enemy army in one bounty attack (scaled by destruction). */
export const BATTLE_LOOT = { common: 40, rare: 70, epic: 110 };
export const FEATURED_BONUS = 1.5;
export const ATTACKS_PER_BOUNTY = 3;
export const DEFENSE_POINTS = 60;
export const placeIndex = (rank) => Math.min(3, rank - 1);
export function rewardsFor(tier, rank, featured = false) {
  const t = TIERS[tier];
  const i = placeIndex(rank);
  const m = featured ? FEATURED_BONUS : 1;
  return { crystals: Math.round(t.crystals[i] * m), stakeCap: Math.round(t.stake[i] * m), trophies: t.trophies[i] };
}

/** NPC guardian army for a tier (used when a bounty has nobody else to fight). */
export function guardianArmy(tier) {
  const g = TIERS[tier].guardian;
  return {
    units: { infantry: 3 + 2 * g, archer: 2 + 2 * g, tank: g - 1, cavalry: g > 2 ? 2 : 0, siege: 0 },
    levels: { infantry: g, archer: g, tank: g, cavalry: g, siege: 1 },
    towers: g,
  };
}

// ── Boss lairs ────────────────────────────────────────────────────────
// Bosses live at fixed lairs on the world map. Every number that decides how hard they are and
// what they drop is here, so balance can be tuned without touching the server.
export const BOSS_TIER_KEYS = ["common", "rare", "epic", "legendary"];
export const BOSS_TIERS = {
  common: {
    name: "Common",
    color: "#a3a3b3",
    minKeep: 1, // a hint shown to players, not a gate
    cooldownMin: 5, // per player, after every attempt
    look: { scale: 1, aura: null },
    champion: { hp: 520, dmg: 18 },
    escort: { units: { infantry: 3, archer: 2, tank: 0, cavalry: 0, siege: 0 }, level: 1, towers: 0 },
    loot: { relic: 0 },
    intel: { chance: 0.1, rarity: { common: 1 } },
  },
  rare: {
    name: "Rare",
    color: "#4f8ee0",
    minKeep: 2,
    cooldownMin: 15,
    look: { scale: 1.5, aura: "#7ba8f2" },
    champion: { hp: 1000, dmg: 25 },
    escort: { units: { infantry: 4, archer: 4, tank: 1, cavalry: 0, siege: 0 }, level: 2, towers: 1 },
    loot: { relic: 0 },
    intel: { chance: 0.25, rarity: { common: 0.6, rare: 0.4 } },
  },
  epic: {
    name: "Epic",
    color: "#8f52d4",
    minKeep: 3,
    cooldownMin: 30,
    look: { scale: 2, aura: "#c49bf2" },
    champion: { hp: 2600, dmg: 42 },
    escort: { units: { infantry: 6, archer: 5, tank: 2, cavalry: 2, siege: 0 }, level: 3, towers: 1 },
    loot: { relic: 0.1 },
    intel: { chance: 0.45, rarity: { common: 0.2, rare: 0.5, epic: 0.3 } },
  },
  legendary: {
    name: "Legendary",
    color: "#f6c33b",
    minKeep: 4,
    cooldownMin: 60,
    look: { scale: 3, aura: "#e23c3c" },
    champion: { hp: 4300, dmg: 60 },
    escort: { units: { infantry: 5, archer: 4, tank: 2, cavalry: 2, siege: 0 }, level: 4, towers: 1 },
    loot: { relic: 0.25 },
    intel: { chance: 0.7, rarity: { rare: 0.3, epic: 0.45, legendary: 0.25 } },
  },
};

/** How each kind of boss fights. Multiplies the tier's champion stats; range and splash are in tiles. */
export const BOSS_LOOKS = {
  ogre: { hp: 1, dmg: 1.15, range: 1.6, speed: 0.8, cooldown: 14, splash: 0 },
  golem: { hp: 1.35, dmg: 0.85, range: 1.6, speed: 0.55, cooldown: 16, splash: 0.8 },
  wyrm: { hp: 1.1, dmg: 0.9, range: 5, speed: 0.7, cooldown: 18, splash: 1.5 },
  lich: { hp: 0.8, dmg: 1, range: 6.5, speed: 0.6, cooldown: 15, splash: 1 },
  titan: { hp: 1.2, dmg: 1.05, range: 1.8, speed: 0.7, cooldown: 15, splash: 1.2 },
  yeti: { hp: 0.95, dmg: 1, range: 1.5, speed: 1.3, cooldown: 11, splash: 0 },
};

/** Intel categories. Each boss's realm decides which kind of intelligence it can drop. */
export const INTEL_CATEGORIES = {
  sports: { name: "Sports", icon: "trophy" },
  crypto: { name: "Crypto", icon: "bolt" },
  economics: { name: "Economics", icon: "coin" },
  general: { name: "General", icon: "scroll" },
};
export const INTEL_RARITIES = ["common", "rare", "epic", "legendary"];
const REALM_INTEL = {
  crownlands: { category: "general", topic: "Politics" },
  frostpeaks: { category: "general", topic: "Weather" },
  ironvein: { category: "crypto", topic: "Crypto" },
  goldmarsh: { category: "economics", topic: "Economics" },
  sunscar: { category: "general", topic: "Commodities" },
  arena: { category: "sports", topic: "Sports" },
  whisperwood: { category: "general", topic: "Culture" },
};

// tint: palette swaps applied to the base look, so bosses sharing a body still look distinct.
const defBoss = (name, tier, realm, look, lore, tint = null, mods = {}) => ({ name, tier, realm, look, lore, tint, mods, intel: REALM_INTEL[realm] });
export const BOSSES = {
  "gravel-king": defBoss("Gravel King Brunt", "common", "crownlands", "ogre", "Claims every road toll in the Crownlands. Nobody remembers voting for him."),
  "malvek": defBoss("Usurper Malvek", "rare", "crownlands", "ogre", "Took a throne by recount and kept it by club.", "royal"),
  "hollow-regent": defBoss("The Hollow Regent", "epic", "crownlands", "lich", "A crown with nobody inside it, still issuing decrees.", "royal"),
  "rimefang": defBoss("Rimefang", "common", "frostpeaks", "yeti", "Hunts whatever the forecast missed."),
  "matron-hail": defBoss("Matron Hailstorm", "rare", "frostpeaks", "yeti", "Her moods arrive three days before the weather does.", "storm"),
  "glacier-wyrm": defBoss("The Glacier Wyrm", "epic", "frostpeaks", "wyrm", "Its breath turns whole valleys into January.", "frost"),
  "slag-golem": defBoss("Slag Golem", "common", "ironvein", "golem", "Built from the scrap of a thousand failed miners."),
  "gasfee-golem": defBoss("The Gas-Fee Golem", "rare", "ironvein", "golem", "Charges you for every step you take toward it.", "ember"),
  "hashforge-colossus": defBoss("The Hashforge Colossus", "legendary", "ironvein", "golem", "Woken by the hum of the deepest rigs. Every blow it lands is final.", "molten"),
  "bog-mudd": defBoss("Bog Ogre Mudd", "common", "goldmarsh", "ogre", "Sits on the marsh's only dry coin pile.", "bog"),
  "inflation-lich": defBoss("The Inflation Lich", "rare", "goldmarsh", "lich", "Each spell costs a little more than the last.", "gold"),
  "ledger-wyrm": defBoss("The Ledger Wyrm", "legendary", "goldmarsh", "wyrm", "Coiled around the oldest treasury in the realm. It never forgets a debt.", "gold"),
  "dune-kesh": defBoss("Dune Titan Kesh", "common", "sunscar", "titan", "Guards a well that has not had water in years."),
  "crude-baron": defBoss("The Crude Baron", "rare", "sunscar", "titan", "Prices everything in barrels, including your life.", "oil"),
  "sandstorm-wyrm": defBoss("The Sandstorm Wyrm", "epic", "sunscar", "wyrm", "Swims through the dunes. You only see it when it wants you to.", "sand"),
  "pit-brawler": defBoss("Pit Brawler Goro", "common", "arena", "ogre", "Lost his first fight. Has not lost one since.", "arena"),
  "the-undefeated": defBoss("The Undefeated", "rare", "arena", "titan", "Twenty seasons, no losses, one very large trophy room.", "arena"),
  "grand-champion": defBoss("The Grand Champion", "legendary", "arena", "titan", "Every crowd in the Arena Plains chants one name. It is not yours.", "champion"),
  "lantern-wisp": defBoss("Lantern Wisp", "common", "whisperwood", "lich", "Leads travellers off the trail and into the charts.", "wisp"),
  "thornwitch": defBoss("The Thornwitch", "rare", "whisperwood", "lich", "Reviews every hero who passes. The reviews are harsh.", "thorn"),
  "elder-treant": defBoss("The Elder Treant", "epic", "whisperwood", "golem", "Older than the forest's oldest story, and tired of hearing it.", "wood"),
};
export const BOSS_KEYS = Object.keys(BOSSES);

/** The full combat setup for a boss: its escort army, levels, towers and the champion itself. */
export function bossArmy(key) {
  const boss = BOSSES[key];
  const t = BOSS_TIERS[boss.tier];
  const L = BOSS_LOOKS[boss.look];
  const m = boss.mods ?? {};
  const lvl = t.escort.level;
  return {
    units: { ...t.escort.units },
    levels: Object.fromEntries(UNIT_KEYS.map((k) => [k, lvl])),
    towers: t.escort.towers,
    champions: [
      {
        look: key, // sprite id: boss_<key>_<frame>
        hp: Math.round(t.champion.hp * L.hp * (m.hp ?? 1)),
        dmg: Math.round(t.champion.dmg * L.dmg * (m.dmg ?? 1)),
        range: L.range,
        speed: L.speed,
        cooldown: L.cooldown,
        splash: L.splash,
      },
    ],
  };
}

// ── Army upgrades ─────────────────────────────────────────────────────
// Crystals buy everything: troops, unit levels (+12% HP and damage per level), buildings, and
// permanent class abilities that change how a battle plays.
// Drills (from bosses) add a small, capped stat bonus on top.

/**
 * Class abilities, unlocked once with Crystals (the on-chain program charges the same prices). A warlord brings up to MAX_LOADOUT into each battle;
 * an ability only does something when that class is on the field.
 */
export const ABILITIES = {
  bulwark: { cls: "guardian", name: "Bulwark", cost: 600, desc: "Guardians absorb more for the troops behind them: Shieldguards 50% (from 35%), Spearmen 25% (from 15%).", counter: "Bombardment splash ignores protection." },
  taunt: { cls: "guardian", name: "Taunt", cost: 600, desc: "In the first round, enemy Rangers and Raiders must attack your Guardians instead of diving your backline.", counter: "Focus Fire ignores it." },
  ambush: { cls: "raider", name: "Ambush", cost: 900, desc: "Raiders striking from a wing lane ignore Guardian protection entirely.", counter: "Raiders in the centre lane still get blocked; Guardians hunt Raiders first." },
  firststrike: { cls: "raider", name: "First Strike", cost: 600, desc: "Raiders get an extra attack at 35% strength in the first round.", counter: "Pinning Shot and an early Ranger volley." },
  volley: { cls: "ranger", name: "Volley", cost: 600, desc: "Each Ranger attack also hits the next target for 25% damage.", counter: "Support aura and spread-out stacks." },
  pinning: { cls: "ranger", name: "Pinning Shot", cost: 600, desc: "Your Rangers target Raider stacks first, and a Raider stack they hit skips its next attack.", counter: "First Strike lands before the pin." },
  bombardment: { cls: "artillery", name: "Bombardment", cost: 900, desc: "Splash hits every slot in the target's row at 50% (normally just the neighbours).", counter: "Raiders diving your Artillery." },
  siegebreaker: { cls: "artillery", name: "Siege Breaker", cost: 600, desc: "Artillery aims at watchtowers and bosses first and hits them twice as hard.", counter: "Useless against armies with no towers or boss." },
  revive: { cls: "support", name: "Revive", cost: 900, desc: "Once per battle, the first of your stacks to be wiped out comes back at 20% health (it regroups and skips its next attack).", counter: "Kill the Support first." },
  rally: { cls: "support", name: "Rally", cost: 600, desc: "+15% damage for your stacks in the Support's lane.", counter: "Raiders diving the Support." },
};
export const ABILITY_KEYS = Object.keys(ABILITIES);
export const MAX_LOADOUT = 2;
/** Keep only real abilities, at most MAX_LOADOUT, no repeats. */
export const cleanLoadout = (list) => [...new Set((Array.isArray(list) ? list : []).filter((k) => k in ABILITIES))].slice(0, MAX_LOADOUT);

// Mastery (+3% HP and damage per rank, once bought with Might) was replaced by abilities. These numbers
// are kept only to refund what players had already spent.
export const LEGACY_MASTERY = { maxRank: 20, baseCost: 25, costGrowth: 1.18 };
/** What Mastery rank r cost (legacy, for refunds). */
export const masteryCost = (rank) => Math.round(LEGACY_MASTERY.baseCost * LEGACY_MASTERY.costGrowth ** (rank - 1));

// ── Gold ──────────────────────────────────────────────────────────────
// Gold is bought with a wallet and bet against other players. The game never creates it as a prize:
// everything paid out was put in by players, less the game's cut. Whole units only, and every
// helper below accounts for each unit, so paid out + cut always equals what went in.
export const GOLD = {
  perUsd: 100, // 100 Gold = $1
  minBuy: 100,
  maxBuy: 10000, // per purchase
  cutBps: 500, // the game's 5%
  minPlayers: 2, // real players a Gold bounty needs; with fewer, entries are refunded
  split: [50, 30, 20], // % of the pot for the top three real players
};
const cutOf = (amount) => Math.floor((amount * GOLD.cutBps) / 10000);

/** Split a Gold bounty's entry fees among the top real players. Empty places go to 1st. */
export function entryPot(pot, players) {
  const places = Math.min(players, GOLD.split.length);
  if (places < 1) return { pot, cut: 0, prizes: [] };
  const share = GOLD.split.slice(0, places);
  share[0] += GOLD.split.slice(places).reduce((a, b) => a + b, 0);
  const net = pot - cutOf(pot);
  const prizes = share.map((s) => Math.floor((net * s) / 100));
  return { pot, cut: pot - prizes.reduce((a, b) => a + b, 0), prizes }; // rounding goes to the cut
}

/**
 * Settle a betting pool: the winning side shares the pool, less the cut, in proportion to each bet.
 * If only one side was backed (or the market was voided) every bet is refunded. The cut never eats
 * into winners' own bets, so a right call never pays back less than it cost.
 * bets: [{ id, side, stake }]. Returns { pool, cut, refunded, payouts: { id: gold } }.
 */
export function betPool(bets, outcome) {
  const sum = (list) => list.reduce((s, b) => s + b.stake, 0);
  const pool = sum(bets);
  const winners = bets.filter((b) => b.side === outcome);
  const won = sum(winners);
  const payouts = {};
  if ((outcome !== "yes" && outcome !== "no") || !won || won === pool) {
    for (const b of bets) payouts[b.id] = b.stake;
    return { pool, cut: 0, refunded: true, payouts };
  }
  const net = pool - Math.min(cutOf(pool), pool - won);
  let paid = 0;
  for (const b of bets) {
    payouts[b.id] = b.side === outcome ? Math.floor((net * b.stake) / won) : 0;
    paid += payouts[b.id];
  }
  return { pool, cut: pool - paid, refunded: false, payouts };
}

/** What a bet would pay if it won and nobody else bet, given the Gold already on each side. */
export function betEstimate(side, stake, yes, no) {
  if (!(stake > 0)) return 0;
  const other = side === "yes" ? "no" : "yes";
  const bets = [{ id: "me", side, stake }, { id: "same", side, stake: side === "yes" ? yes : no }, { id: "other", side: other, stake: side === "yes" ? no : yes }];
  return betPool(bets, side).payouts.me;
}

/** Crystals for beating a boss, by tier, and the most a warlord can earn from bosses per day (UTC). */
export const BOSS_CRYSTALS = { common: 25, rare: 75, epic: 200, legendary: 500 };
export const BOSS_CRYSTALS_DAILY = 600;

export const DRILLS = {
  perPoint: 0.005, // +0.5% HP and damage per point on one unit type
  maxPerUnit: 30, // up to +15% per unit type
  dailyCap: 12, // points a warlord can earn from bosses per day (UTC)
  perTier: { common: 1, rare: 2, epic: 4, legendary: 8 },
};
/** HP / damage bonus fraction from drill points on one unit type. */
export const drillBonus = (points) => Math.min(DRILLS.maxPerUnit, Math.max(0, points ?? 0)) * DRILLS.perPoint;

// ── Loot ──────────────────────────────────────────────────────────────
export const MATERIALS = {
  timber: { name: "Timber", desc: "Seasoned beams for walls and halls." },
  stone: { name: "Cut Stone", desc: "Dressed blocks for keeps and towers." },
  iron: { name: "Iron Ingots", desc: "Bands, hinges and arrowheads." },
};
export const MATERIAL_KEYS = Object.keys(MATERIALS);
/** Each material spent takes this many Crystals off a building upgrade, up to MATERIAL_MAX_SHARE of it. */
export const MATERIAL_VALUE = 20;
export const MATERIAL_MAX_SHARE = 0.5;

/** Permanent passive bonuses. `minTier` is the weakest boss tier that can drop it. */
export const RELICS = {
  "gravel-crown": { name: "Crown of the Gravel King", desc: "+1 Watchtower when rivals attack you.", minTier: "rare", effect: { towers: 1 } },
  "ledger-scale": { name: "Ledger Scale", desc: "+5% Vault capacity.", minTier: "rare", effect: { vault: 0.05 } },
  "hashforge-ember": { name: "Hashforge Ember", desc: "+5% Siege damage.", minTier: "rare", effect: { dmg: { siege: 0.05 } } },
  "rime-horn": { name: "Rimefang's Horn", desc: "+5% Rider damage.", minTier: "rare", effect: { dmg: { cavalry: 0.05 } } },
  "thorn-quiver": { name: "Thornwitch Quiver", desc: "+5% Archer damage.", minTier: "rare", effect: { dmg: { archer: 0.05 } } },
  "arena-belt": { name: "Champion's Belt", desc: "+5% Spearman damage.", minTier: "epic", effect: { dmg: { infantry: 0.05 } } },
  "dune-plate": { name: "Dune Titan Plate", desc: "+5% Shieldguard damage.", minTier: "epic", effect: { dmg: { tank: 0.05 } } },
  "regent-seal": { name: "Seal of the Hollow Regent", desc: "+10% Vault capacity.", minTier: "epic", effect: { vault: 0.1 } },
  "wyrm-heart": { name: "Wyrm Heart", desc: "+5% damage for every unit.", minTier: "legendary", effect: { dmg: { all: 0.05 } } },
  "colossus-core": { name: "Colossus Core", desc: "+2 Watchtowers when rivals attack you.", minTier: "legendary", effect: { towers: 2 } },
};
export const RELIC_KEYS = Object.keys(RELICS);

/**
 * Information Relic: the Spyglass of the Watch. Dropped by rare and stronger bosses; using one on a
 * rival reveals their Warlord dossier (formations, orders, abilities and tendencies, from their
 * indexed battle history). That intel is only available this way.
 */
export const INFO_RELIC = { name: "Spyglass of the Watch", desc: "Use it on a rival warlord to read their Warlord dossier: how they line up, which orders and abilities they favour, and how to beat them.", chance: { common: 0, rare: 0.2, epic: 0.35, legendary: 0.5 } };

/** Combined passive bonuses of the relics a player owns. */
export function relicEffects(relics = {}) {
  const fx = { vault: 0, towers: 0, dmg: {} };
  for (const id of Object.keys(relics ?? {})) {
    const e = RELICS[id]?.effect;
    if (!e) continue;
    fx.vault += e.vault ?? 0;
    fx.towers += e.towers ?? 0;
    for (const [k, v] of Object.entries(e.dmg ?? {})) fx.dmg[k] = (fx.dmg[k] ?? 0) + v;
  }
  return fx;
}
/** Vault capacity including relic bonuses. */
export const vaultCapWith = (vault, fx) => Math.round(vaultCapacity(vault) * (1 + (fx?.vault ?? 0)));
/** How many materials an upgrade can use and the Crystals they save. */
export function materialDiscount(cost, have) {
  const max = Math.floor(((cost ?? 0) * MATERIAL_MAX_SHARE) / MATERIAL_VALUE);
  const use = Math.max(0, Math.min(max, have ?? 0));
  return { materials: use, crystals: use * MATERIAL_VALUE };
}

const tierIndex = (t) => BOSS_TIER_KEYS.indexOf(t);
function weighted(rnd, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [k, w] of entries) if ((r -= w) < 0) return k;
  return entries[entries.length - 1]?.[0];
}

/**
 * Roll a boss's loot: drill points (a minor army upgrade), sometimes a relic, sometimes an
 * intelligence report. Bosses also give Crystals (BOSS_CRYSTALS), never Gold. Pure: the same rnd sequence gives the same loot.
 * `owned` relics are skipped so a relic drop is always something new (no relic if all are owned).
 * `forceIntel` (dev tools) guarantees an intel drop of that rarity.
 * @param {string} tier
 * @param {() => number} rnd
 * @param {{ owned?: Record<string, unknown>, forceIntel?: string | null }} [opts]
 */
export function rollLoot(tier, rnd, { owned = {}, forceIntel = null } = {}) {
  const t = BOSS_TIERS[tier];
  /** @type {{ drills: number, relic: string | null, intel: { rarity: string } | null, spyglass: boolean }} */
  const loot = { drills: DRILLS.perTier[tier] ?? 0, relic: null, intel: null, spyglass: false };
  if (rnd() < t.loot.relic) {
    const pool = RELIC_KEYS.filter((k) => tierIndex(RELICS[k].minTier) <= tierIndex(tier) && !owned[k]);
    if (pool.length) loot.relic = pool[Math.floor(rnd() * pool.length)];
  }
  if (forceIntel) loot.intel = { rarity: forceIntel };
  else if (rnd() < t.intel.chance) loot.intel = { rarity: weighted(rnd, t.intel.rarity) };
  // rolled last, so the rolls above stay exactly as they were
  if (rnd() < (INFO_RELIC.chance[tier] ?? 0)) loot.spyglass = true;
  return loot;
}

// ── Predictions ───────────────────────────────────────────────────────
/** Price (bps) to buy a side, from the YES bid/ask. */
export function sidePriceBps(side, yesBidBps, yesAskBps) {
  return side === "yes" ? yesAskBps : 10000 - yesBidBps;
}
/** Brier score (0 best, 1 worst) of a confidence in the chosen side. */
export function brier(side, confBps, outcome) {
  const pYes = side === "yes" ? confBps / 10000 : 1 - confBps / 10000;
  const o = outcome === "yes" ? 1 : 0;
  return (pYes - o) * (pYes - o);
}
/** Crystals for a settled call: only honest, accurate confidence earns them. */
export const crystalsFor = (b) => Math.max(0, Math.round((0.25 - b) * 240));

// ── Achievements → Solana collectibles ────────────────────────────────
export const BADGES = {
  "first-blood": { name: "First Blood", desc: "Win your first battle.", icon: "swords" },
  champion: { name: "Bounty Champion", desc: "Finish 1st in a bounty.", icon: "crown" },
  oracle: { name: "Oracle", desc: "Make a correct prediction.", icon: "eye" },
  "called-it": { name: "Called It", desc: "Be right with 80%+ confidence.", icon: "star" },
  cartographer: { name: "Cartographer", desc: "Discover 10 bounties.", icon: "map" },
  warlord: { name: "Warlord", desc: "Win 10 battles.", icon: "shield" },
  stronghold: { name: "Stronghold", desc: "Raise your Keep to level 3.", icon: "castle" },
  "boss-slayer": { name: "Boss Slayer", desc: "Defeat a boss in its lair.", icon: "skull" },
  "giant-killer": { name: "Giant Killer", desc: "Defeat a Legendary boss.", icon: "sword" },
  "relic-hunter": { name: "Relic Hunter", desc: "Own 3 relics.", icon: "chest" },
  spymaster: { name: "Spymaster", desc: "Collect 10 intelligence reports.", icon: "scroll" },
  "first-profit": { name: "First Profit", desc: "Win Gold on a prediction bet.", icon: "coin" },
  "master-at-arms": { name: "Master-at-Arms", desc: "Unlock 5 class abilities.", icon: "helmet" },
  gladiator: { name: "Gladiator", desc: "Win a Colosseum duel.", icon: "swords" },
};

// ── The Colosseum: 1v1 duels for Gold ────────────────────────────────
// Both warlords put up the same Gold and make a call on the same live Gemini market. The armies
// fight at once: the winner takes the steel half of the pot. The other half waits for Gemini to
// settle the market and goes to the better-calibrated call (lower Brier score); a tie splits it.
export const COLOSSEUM = {
  maxStake: 1000, // Gold per side
  steelShare: 0.5, // of the pot after the cut; the rest is the foresight half
  openPerPlayer: 3, // open challenges at once
  botAcceptSec: 25, // a rival warlord accepts an untaken free challenge (they never play for Gold) after this long
  minConfBps: 5000,
  maxConfBps: 9900,
};
/** Split a duel pot: [steel half, foresight half, the game's cut]. */
export function duelPot(stake) {
  const pot = stake * 2;
  const cut = cutOf(pot);
  const steel = Math.floor((pot - cut) * COLOSSEUM.steelShare);
  return { pot, cut, steel, foresight: pot - cut - steel };
}
export const BADGE_IDS = Object.keys(BADGES);

export const BOT_NAMES = [
  "Sir Slippage",
  "Baroness Basis",
  "Count Theta",
  "Duke Delta",
  "Lady Liquidity",
  "Margin Mae",
  "The Arbiter",
  "Old Man Vega",
  "Captain Spread",
  "Dame Drawdown",
  "Lord Leverage",
  "Brother Beta",
];
