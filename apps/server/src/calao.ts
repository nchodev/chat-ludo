import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  CALAO_BETTING_MS,
  CALAO_CRASHED_MS,
  DEFAULT_CALAO_CONFIG,
  calaoCapMultiplier,
  calaoMultiplierAt,
  calaoPayout,
  calaoRoundMessage,
  calaoTimeTo,
  crashPointFromDigest,
  isCalaoSlot,
  parseCalaoAuto,
  stakeConfig,
  validateCalaoConfig,
  type CalaoBetView,
  type CalaoConfig,
  type CalaoPastRound,
  type CalaoPhase,
  type CalaoRoundView,
} from '@ludo/engine';
import * as db from './db';

const SETTING = 'calao';
const HISTORY = 20;
/** How often the flight is checked for automatic cash-outs and the end. */
const TICK_MS = 50;
/** Bet changes are sent to watchers at most this often. */
const BETS_FLUSH_MS = 200;

let config: CalaoConfig = DEFAULT_CALAO_CONFIG;

export function loadCalaoSettings() {
  const saved = validateCalaoConfig(db.getSetting(SETTING) ?? DEFAULT_CALAO_CONFIG);
  config = typeof saved === 'string' ? DEFAULT_CALAO_CONFIG : saved;
}

export function calaoConfig(): CalaoConfig {
  return { ...config };
}

export function saveCalaoConfig(next: CalaoConfig) {
  config = next;
  db.saveSetting(SETTING, next);
}

export class CalaoError extends Error {}

interface Bet {
  id: string;
  userId: number;
  player: string;
  slot: number;
  stake: number;
  auto: number | null;
  /** Multiplier the bet is cashed out at by itself: the player's automatic one or the payout cap. */
  target: number;
  cashedAt: number | null;
  payout: number | null;
}

interface Round {
  id: string;
  seed: string;
  commit: string;
  crash: number;
  houseEdge: number;
  phase: CalaoPhase;
  takeOffAt: number;
  crashedAt: number | null;
  /** Keyed by `${userId}:${slot}`. */
  bets: Map<string, Bet>;
}

export interface CalaoTransport {
  round(view: CalaoRoundView): void;
  bets(roundId: string, bets: CalaoBetView[]): void;
}

/**
 * The one Calao flight everyone watches, round after round: bets for CALAO_BETTING_MS, the flight
 * until the drawn crash point, then a pause. Coins move in the database as each bet is taken,
 * cashed out or lost, so a restart only has to give back the bets still in the air.
 */
export class CalaoGame {
  private round: Round;
  private history: CalaoPastRound[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(
    private transport: CalaoTransport,
    private now: () => number = Date.now,
  ) {
    this.history = db.recentCalaoRounds(HISTORY);
    this.round = this.drawRound();
  }

  /** Runs the rounds on timers; tests drive them by hand instead. */
  start() {
    this.running = true;
    this.openBets();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.timer = this.flushTimer = null;
  }

  private drawRound(): Round {
    const id = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
    const seed = randomBytes(32).toString('hex');
    const houseEdge = config.houseEdge;
    const digest = createHmac('sha256', seed).update(calaoRoundMessage(id)).digest();
    return {
      id,
      seed,
      commit: createHash('sha256').update(seed).digest('hex'),
      crash: crashPointFromDigest(digest, houseEdge),
      houseEdge,
      phase: 'betting',
      takeOffAt: this.now() + CALAO_BETTING_MS,
      crashedAt: null,
      bets: new Map(),
    };
  }

  /** Starts taking bets for the current round (a fresh one after a flight). */
  openBets() {
    if (this.round.phase === 'crashed') this.round = this.drawRound();
    this.round.takeOffAt = this.now() + CALAO_BETTING_MS;
    this.transport.round(this.view());
    this.schedule(() => this.takeOff(), CALAO_BETTING_MS);
  }

  takeOff() {
    const round = this.round;
    if (round.phase !== 'betting') return;
    round.phase = 'flying';
    round.takeOffAt = this.now();
    this.transport.round(this.view());
    this.tick();
  }

  /** When the bird flies off, on the server clock. */
  private crashTime(round = this.round) {
    return round.takeOffAt + calaoTimeTo(round.crash);
  }

  /** Pays automatic cash-outs reached so far, and ends the flight once the crash point is reached. */
  tick() {
    const round = this.round;
    if (round.phase !== 'flying') return;
    const now = this.now();
    if (now >= this.crashTime()) {
      this.crash();
      return;
    }
    const reached = calaoMultiplierAt(now - round.takeOffAt);
    for (const bet of round.bets.values()) {
      if (bet.cashedAt === null && bet.target <= reached) this.pay(bet, bet.target);
    }
    this.schedule(() => this.tick(), TICK_MS);
  }

  crash() {
    const round = this.round;
    if (round.phase !== 'flying') return;
    // Automatic cash-outs up to the crash point win, even those the last tick did not reach.
    for (const bet of round.bets.values()) {
      if (bet.cashedAt === null && bet.target <= round.crash) this.pay(bet, bet.target);
    }
    round.phase = 'crashed';
    round.crashedAt = this.now();
    db.closeCalaoRound({ id: round.id, crash: round.crash, commit: round.commit, seed: round.seed, houseEdge: round.houseEdge });
    this.history.unshift({ id: round.id, crash: round.crash, commit: round.commit, seed: round.seed, houseEdge: round.houseEdge });
    this.history.length = Math.min(this.history.length, HISTORY);
    this.flushBets();
    this.transport.round(this.view());
    this.schedule(() => this.openBets(), CALAO_CRASHED_MS);
  }

  private schedule(run: () => void, ms: number) {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(run, ms);
  }

  private pay(bet: Bet, multiplier: number): number {
    const payout = calaoPayout(bet.stake, multiplier, config.maxPayout);
    if (!db.winCalaoBet(bet.id, multiplier, payout)) throw new CalaoError('Cette mise est déjà réglée.');
    bet.cashedAt = multiplier;
    bet.payout = payout;
    this.betsChanged();
    return payout;
  }

  /** Whether new bets are taken: the game is on and Premium is open. */
  isOpen() {
    return config.enabled && stakeConfig().premiumEnabled;
  }

  bet(userId: number, player: string, request: { slot: unknown; stake: unknown; auto: unknown }) {
    const round = this.round;
    if (!this.isOpen()) throw new CalaoError('Calao est momentanément en pause.');
    if (round.phase !== 'betting' || this.now() >= round.takeOffAt) throw new CalaoError('Le calao s’est déjà envolé : attends la prochaine manche.');
    if (!isCalaoSlot(request.slot)) throw new CalaoError('Mise inconnue.');
    const key = `${userId}:${request.slot}`;
    if (round.bets.has(key)) throw new CalaoError('Tu as déjà misé ici pour cette manche.');
    const stake = Number(request.stake);
    if (!Number.isInteger(stake) || stake < config.minBet || stake > config.maxBet) {
      throw new CalaoError(`La mise doit être entre ${config.minBet.toLocaleString('fr-FR')} et ${config.maxBet.toLocaleString('fr-FR')} pièces Premium.`);
    }
    const auto = parseCalaoAuto(request.auto);
    if (auto === undefined) throw new CalaoError('Encaissement automatique invalide.');
    // Unique even when a bet taken back is placed again in the same slot.
    const id = `${round.id}-${userId}-${request.slot}-${randomBytes(3).toString('hex')}`;
    const error = db.placeCalaoBet(id, round.id, userId, stake);
    if (error) throw new CalaoError(error);
    const target = Math.min(auto ?? Infinity, calaoCapMultiplier(stake, config.maxPayout));
    round.bets.set(key, { id, userId, player, slot: request.slot, stake, auto, target, cashedAt: null, payout: null });
    this.betsChanged();
  }

  cancel(userId: number, slot: unknown) {
    const round = this.round;
    const bet = isCalaoSlot(slot) ? round.bets.get(`${userId}:${slot}`) : undefined;
    if (!bet) throw new CalaoError('Aucune mise à annuler.');
    if (round.phase !== 'betting') throw new CalaoError('Trop tard : le calao a décollé.');
    if (!db.refundCalaoBet(bet.id, 'calao_cancel')) throw new CalaoError('Cette mise est déjà réglée.');
    round.bets.delete(`${userId}:${slot}`);
    this.betsChanged();
  }

  cashOut(userId: number, slot: unknown): { multiplier: number; payout: number } {
    const round = this.round;
    const bet = isCalaoSlot(slot) ? round.bets.get(`${userId}:${slot}`) : undefined;
    if (!bet) throw new CalaoError('Aucune mise en cours.');
    if (bet.cashedAt !== null) throw new CalaoError('Déjà encaissé.');
    if (round.phase !== 'flying') throw new CalaoError(round.phase === 'betting' ? 'Le calao n’a pas encore décollé.' : 'Trop tard : le calao s’est envolé.');
    const now = this.now();
    if (now >= this.crashTime()) {
      this.crash();
      throw new CalaoError('Trop tard : le calao s’est envolé.');
    }
    const multiplier = Math.min(calaoMultiplierAt(now - round.takeOffAt), bet.target);
    return { multiplier, payout: this.pay(bet, multiplier) };
  }

  private betsChanged() {
    if (this.flushTimer) return;
    if (!this.running) {
      this.flushBets();
      return;
    }
    this.flushTimer = setTimeout(() => this.flushBets(), BETS_FLUSH_MS);
  }

  private flushBets() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.transport.bets(this.round.id, this.betViews());
  }

  private betViews(): CalaoBetView[] {
    return [...this.round.bets.values()]
      .map(({ id, player, slot, stake, auto, cashedAt, payout }) => ({ id, player, slot, stake, auto, cashedAt, payout }))
      .sort((a, b) => b.stake - a.stake);
  }

  view(): CalaoRoundView {
    const round = this.round;
    const over = round.phase === 'crashed';
    return {
      id: round.id,
      phase: round.phase,
      serverNow: this.now(),
      takeOffAt: round.takeOffAt,
      crash: over ? round.crash : null,
      crashedAt: round.crashedAt,
      commit: round.commit,
      seed: over ? round.seed : null,
      houseEdge: round.houseEdge,
      bets: this.betViews(),
      history: this.history,
      limits: { minBet: config.minBet, maxBet: config.maxBet, maxPayout: config.maxPayout },
      open: this.isOpen(),
    };
  }

  /** Coins in the air right now, for the admins. */
  live(): { phase: CalaoPhase; bets: number; staked: number } {
    const bets = [...this.round.bets.values()];
    return { phase: this.round.phase, bets: bets.length, staked: bets.reduce((sum, b) => sum + b.stake, 0) };
  }
}
