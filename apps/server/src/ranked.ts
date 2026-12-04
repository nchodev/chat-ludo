import {
  LEAGUES,
  SEASON_MIN_GAMES,
  leagueOf,
  previousSeason,
  rateGame,
  seasonOf,
  utcDay,
  type Duel,
  type GameId,
  type RatingChange,
} from '@ludo/engine';
import * as db from './db';
import { sameOrigin, type Origin } from './identity';
import { notify } from './notify';

/**
 * Ranked play. Only quick-match games without a stake count: opponents are strangers (no trading wins
 * between friends) and no rating is ever tied to money.
 * Two accounts from one device never rate each other. Seasons last a calendar month (UTC).
 */

export interface RankedSeat {
  userId: number;
  /** Where the player connected from, to tell two accounts of one device apart. */
  origin?: Origin;
}

export function currentSeason(now = Date.now()): string {
  return seasonOf(utcDay(new Date(now)));
}

/**
 * Rates a finished game. `beats(i, j)` says whether seat i beat seat j (1), drew with them (0.5),
 * lost (0) or neither (null: two losers of a Ludo game, or allies). Returns each rated player's change.
 */
export function rateFinishedGame(
  game: GameId,
  seats: RankedSeat[],
  beats: (i: number, j: number) => 1 | 0.5 | 0 | null,
  now = Date.now(),
): Map<number, RatingChange> {
  const changes = new Map<number, RatingChange>();
  const season = currentSeason(now);
  const duels: Duel[] = [];
  for (let i = 0; i < seats.length; i++) {
    for (let j = i + 1; j < seats.length; j++) {
      if (seats[i].userId === seats[j].userId) continue;
      // Same device only: mobile carriers put many strangers behind one address.
      if (sameOrigin(seats[i].origin, seats[j].origin, false)) continue;
      const score = beats(i, j);
      if (score !== null) duels.push({ a: i, b: j, score });
    }
  }
  if (duels.length === 0) return changes;

  const before = seats.map((s) => db.ratingOf(s.userId, game, season));
  const after = rateGame(before, duels);
  seats.forEach((seat, i) => {
    if (!duels.some((d) => d.a === i || d.b === i)) return;
    const won = duels.some((d) => (d.a === i && d.score === 1) || (d.b === i && d.score === 0));
    db.saveRating(seat.userId, game, season, after[i], won);
    const league = leagueOf(after[i]).id;
    const leagueBefore = leagueOf(before[i].rating).id;
    changes.set(seat.userId, { game, before: before[i].rating, after: after[i], league, leagueBefore: league !== leagueBefore ? leagueBefore : null });
  });
  return changes;
}

const GAME_NAME: Record<GameId, { fr: string; en: string }> = {
  ludo: { fr: 'Ludo', en: 'Ludo' },
  dames: { fr: 'Dames', en: 'Draughts' },
  awale: { fr: 'Awalé', en: 'Awalé' },
};

/**
 * Pays last season's rewards, once: Free coins for the best league each player reached in each game,
 * provided they played enough rated games of it.
 */
export function payLastSeason(now = Date.now()): number {
  const season = previousSeason(currentSeason(now));
  if (db.getSetting<string>('season_rewarded') === season) return 0;
  let paid = 0;
  for (const f of db.seasonFinishers(season, SEASON_MIN_GAMES)) {
    const league = leagueOf(f.peak);
    if (!db.paySeasonReward(f.userId, f.game, season, league.id, league.reward)) continue;
    paid++;
    const name = GAME_NAME[f.game] ?? { fr: f.game, en: f.game };
    notify(f.userId, {
      kind: 'game',
      title: `Saison terminée : ${league.name} en ${name.fr}`,
      body: `+${league.reward} pièces Free pour ta ligue. Une nouvelle saison commence : à toi de monter encore !`,
      titleEn: `Season over: ${league.nameEn} in ${name.en}`,
      bodyEn: `+${league.reward} Free coins for your league. A new season starts: climb even higher!`,
      url: '/classement',
    });
  }
  db.saveSetting('season_rewarded', season);
  return paid;
}

export function startSeasons() {
  const tick = () => {
    try {
      const n = payLastSeason();
      if (n) console.log(`Récompenses de saison versées à ${n} classement(s)`);
    } catch (err) {
      console.error('Récompenses de saison impossibles', err);
    }
  };
  tick();
  return setInterval(tick, 60 * 60_000);
}

export { LEAGUES };
