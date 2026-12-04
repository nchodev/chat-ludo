import type { GameId } from './games';

/**
 * Ranked play: an Elo rating per game and per monthly season, and the league it puts the player in.
 * Only quick-match games without a stake between real players count (see the server), so friends
 * can't trade wins in private rooms and no rating is ever tied to money.
 */

export const RATING_START = 1000;
/** Points at stake against an equal opponent: more while a player's rating is still finding its level. */
export const K_PROVISIONAL = 40;
export const K_SETTLED = 24;
export const PROVISIONAL_GAMES = 20;
/** At a new season, ratings move this far back towards the start (0.5: half way). */
export const SEASON_CARRY = 0.5;
/** Rated games of a season needed for its end-of-season reward. */
export const SEASON_MIN_GAMES = 10;

export type LeagueId = 'bronze' | 'silver' | 'gold' | 'diamond' | 'master';

export interface League {
  id: LeagueId;
  name: string;
  nameEn: string;
  /** Lowest rating of the league. */
  min: number;
  /** Free coins for reaching it during a season (with enough rated games). */
  reward: number;
  color: string;
}

export const LEAGUES: League[] = [
  { id: 'bronze', name: 'Bronze', nameEn: 'Bronze', min: 0, reward: 50, color: '#cd7f32' },
  { id: 'silver', name: 'Argent', nameEn: 'Silver', min: 1100, reward: 150, color: '#c0c7cf' },
  { id: 'gold', name: 'Or', nameEn: 'Gold', min: 1250, reward: 300, color: '#ffbc38' },
  { id: 'diamond', name: 'Diamant', nameEn: 'Diamond', min: 1400, reward: 600, color: '#53bdeb' },
  { id: 'master', name: 'Maître', nameEn: 'Master', min: 1550, reward: 1000, color: '#c792ea' },
];

export function leagueOf(rating: number): League {
  let league = LEAGUES[0];
  for (const l of LEAGUES) if (rating >= l.min) league = l;
  return league;
}

/** The league after this one, and the rating it starts at; null in the top league. */
export function nextLeague(rating: number): League | null {
  return LEAGUES.find((l) => l.min > rating) ?? null;
}

/** Season of a UTC day: its month, e.g. "2026-12". */
export function seasonOf(day: string): string {
  return day.slice(0, 7);
}

export function previousSeason(season: string): string {
  const [y, m] = season.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** When a season ends (first instant of the next month, UTC), in ms. */
export function seasonEnd(season: string): number {
  const [y, m] = season.split('-').map(Number);
  return Date.UTC(y, m, 1);
}

/** Where a rating of last season starts this season. */
export function carryOver(rating: number): number {
  return Math.round(RATING_START + (rating - RATING_START) * SEASON_CARRY);
}

/** Chance (0–1) that a player rated `a` beats one rated `b`. */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export interface RatedPlayer {
  rating: number;
  /** Rated games already played this season. */
  games: number;
}

/**
 * One result between two players of the game: `score` is 1 when `a` beat `b`, 0.5 for a draw.
 * A Ludo game gives one per winner and loser; losers between themselves give nothing.
 */
export interface Duel {
  a: number;
  b: number;
  score: 1 | 0.5 | 0;
}

/**
 * New ratings after a game, in the order of `players`. The stake of a game is shared among its duels,
 * the same on both sides, so a Ludo winner of four takes 12 and each loser gives 4 (nothing is created or lost).
 */
export function rateGame(players: RatedPlayer[], duels: Duel[]): number[] {
  const delta = players.map(() => 0);
  const duelsOf = players.map((_, i) => duels.filter((d) => d.a === i || d.b === i).length);
  for (const { a, b, score } of duels) {
    const ra = players[a].rating;
    const rb = players[b].rating;
    const ea = expectedScore(ra, rb);
    const share = Math.max(duelsOf[a], duelsOf[b]);
    const k = (i: number) => (players[i].games < PROVISIONAL_GAMES ? K_PROVISIONAL : K_SETTLED) / share;
    delta[a] += k(a) * (score - ea);
    delta[b] += k(b) * (1 - score - (1 - ea));
  }
  return players.map((p, i) => Math.max(0, Math.round(p.rating + delta[i])));
}

/** A player's change after one rated game, as the end-of-game screen shows it. */
export interface RatingChange {
  game: GameId;
  before: number;
  after: number;
  league: LeagueId;
  /** The league before the game, when it changed. */
  leagueBefore: LeagueId | null;
}
