/**
 * Calao: a hornbill takes off and a multiplier climbs while it flies. Players stake Premium coins
 * before take-off and cash out whenever they like; whoever is still in when the bird flies off
 * loses the stake. Every round's flight is drawn before the bets, provably fair:
 *   commit = SHA-256(seed) is shown during the bets,
 *   crash  = crashPointFromDigest(HMAC-SHA256(seed, "calao:<roundId>"), houseEdge),
 *   and the seed is revealed once the bird has flown off.
 */

export type CalaoPhase = 'betting' | 'flying' | 'crashed';

/** Each player can hold this many bets in one round (two panels on screen). */
export const CALAO_SLOTS = 2;
/** Highest multiplier a flight can reach. */
export const CALAO_MAX_MULTIPLIER = 1000;
/** Growth of the multiplier: m(t) = e^(k·t), t in ms. ×2 after ~9.9 s, ×10 after ~33 s. */
export const CALAO_GROWTH = 0.00007;
/** Bets are taken this long before each take-off. */
export const CALAO_BETTING_MS = 7_000;
/** Pause after the bird flew off, so everyone sees where it stopped. */
export const CALAO_CRASHED_MS = 4_000;
/** Lowest and highest automatic cash-out a player can set. */
export const CALAO_MIN_AUTO = 1.01;
export const CALAO_MAX_AUTO = CALAO_MAX_MULTIPLIER;

export interface CalaoConfig {
  /** Off: no new bet is taken; bets already in the air still play out. */
  enabled: boolean;
  minBet: number;
  maxBet: number;
  /** Most a single bet can win (stake included): such a bet is cashed out by itself at that amount. */
  maxPayout: number;
  /** Share of the stakes the platform keeps on average, e.g. 0.03. */
  houseEdge: number;
}

export const DEFAULT_CALAO_CONFIG: CalaoConfig = {
  enabled: true,
  minBet: 100,
  maxBet: 50_000,
  maxPayout: 1_000_000,
  houseEdge: 0.03,
};

export const CALAO_EDGE_BOUNDS = { min: 0.01, max: 0.1 } as const;
export const CALAO_AMOUNT_BOUNDS = { min: 10, max: 10_000_000 } as const;

/** Checks settings edited by the admins; returns them cleaned or an error message. */
export function validateCalaoConfig(raw: unknown): CalaoConfig | string {
  const input = (raw ?? {}) as Record<string, unknown>;
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_CALAO_CONFIG.enabled;
  const minBet = Number(input.minBet);
  const maxBet = Number(input.maxBet);
  const maxPayout = Number(input.maxPayout);
  const houseEdge = Number(input.houseEdge);
  const { min, max } = CALAO_AMOUNT_BOUNDS;
  for (const [label, value] of [
    ['La mise minimale', minBet],
    ['La mise maximale', maxBet],
    ['Le gain maximal', maxPayout],
  ] as const) {
    if (!Number.isInteger(value) || value < min || value > max) return `${label} doit être un nombre entier entre ${min} et ${max.toLocaleString('fr-FR')}.`;
  }
  if (minBet > maxBet) return 'La mise minimale ne peut pas dépasser la mise maximale.';
  if (maxPayout < maxBet * 2) return 'Le gain maximal doit valoir au moins deux fois la mise maximale.';
  if (!Number.isFinite(houseEdge) || houseEdge < CALAO_EDGE_BOUNDS.min || houseEdge > CALAO_EDGE_BOUNDS.max) {
    return `L’avantage de la maison doit être entre ${CALAO_EDGE_BOUNDS.min * 100} % et ${CALAO_EDGE_BOUNDS.max * 100} %.`;
  }
  return { enabled, minBet, maxBet, maxPayout, houseEdge: Math.round(houseEdge * 1000) / 1000 };
}

/** Rounds a multiplier down to the hundredth, as it is shown and paid. */
export function floorMultiplier(m: number): number {
  return Math.floor(m * 100 + 1e-9) / 100;
}

/** Multiplier shown `ms` after take-off. */
export function calaoMultiplierAt(ms: number): number {
  return Math.min(CALAO_MAX_MULTIPLIER, floorMultiplier(Math.exp(CALAO_GROWTH * Math.max(0, ms))));
}

/** Time after take-off at which the multiplier reaches `m`. */
export function calaoTimeTo(m: number): number {
  return Math.ceil(Math.log(Math.max(1, m)) / CALAO_GROWTH);
}

export const calaoRoundMessage = (roundId: string) => `calao:${roundId}`;

/**
 * Where the bird flies off, from the round's HMAC digest. The first 52 bits give r in [0, 1); the
 * flight lasts until (1 − edge) / (1 − r), so cashing out at any m pays m × P(crash ≥ m) = 1 − edge.
 */
export function crashPointFromDigest(digest: Uint8Array, houseEdge: number): number {
  let r = 0;
  for (let i = 0; i < 6; i++) r = r * 256 + digest[i]!;
  r = r * 16 + (digest[6]! >> 4); // 52 bits
  const unit = r / 2 ** 52;
  const crash = floorMultiplier((1 - houseEdge) / (1 - unit));
  return Math.min(CALAO_MAX_MULTIPLIER, Math.max(1, crash));
}

/** What a bet pays when cashed out at `multiplier`, capped at the configured maximum. */
export function calaoPayout(stake: number, multiplier: number, maxPayout: number): number {
  return Math.min(maxPayout, Math.floor(stake * multiplier + 1e-9));
}

/** Lowest multiplier at which a bet of `stake` reaches the payout cap. */
export function calaoCapMultiplier(stake: number, maxPayout: number): number {
  return Math.ceil((maxPayout / stake) * 100) / 100;
}

export function isCalaoSlot(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < CALAO_SLOTS;
}

/** A valid automatic cash-out (rounded to the hundredth), null for none, undefined if invalid. */
export function parseCalaoAuto(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < CALAO_MIN_AUTO || n > CALAO_MAX_AUTO) return undefined;
  return floorMultiplier(n);
}

export interface CalaoBetView {
  id: string;
  player: string;
  slot: number;
  stake: number;
  /** Automatic cash-out the player set; null for none. */
  auto: number | null;
  /** Multiplier the bet was cashed out at, once it was. */
  cashedAt: number | null;
  payout: number | null;
}

export interface CalaoPastRound {
  id: string;
  crash: number;
  commit: string;
  seed: string;
  houseEdge: number;
}

export interface CalaoRoundView {
  id: string;
  phase: CalaoPhase;
  /** Server clock when this view was sent, to line the client's animation up with it. */
  serverNow: number;
  /** When bets close and the bird takes off. */
  takeOffAt: number;
  /** Where the bird flew off, once it has. */
  crash: number | null;
  /** When the bird flew off (server clock), once it has. */
  crashedAt: number | null;
  commit: string;
  seed: string | null;
  houseEdge: number;
  bets: CalaoBetView[];
  /** Latest finished rounds, most recent first. */
  history: CalaoPastRound[];
  limits: { minBet: number; maxBet: number; maxPayout: number };
  /** False while the admins have paused the game: no new bets. */
  open: boolean;
}

export interface CalaoBetRequest {
  slot: number;
  stake: number;
  auto: number | null;
}
