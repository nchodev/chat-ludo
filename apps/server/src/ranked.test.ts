/**
 * Ranked play: ratings per game and season, and end-of-season rewards.
 * Run with: npm test -w @ludo/server
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAGUES, RATING_START, SEASON_MIN_GAMES, normalizeProfile } from '@ludo/engine';
import { createUser, getUser, ratingOf, saveRating, seasonRewardsOf } from './db';
import { payLastSeason, rateFinishedGame } from './ranked';

let count = 0;
const newUser = () => createUser(`classe${++count}`, 'x', normalizeProfile({})).id;
const DEC = Date.UTC(2031, 11, 15, 12);

test('une victoire fait monter le gagnant et descendre le perdant, par jeu', () => {
  const a = newUser();
  const b = newUser();
  const changes = rateFinishedGame('dames', [{ userId: a }, { userId: b }], (i) => (i === 0 ? 1 : 0), DEC);
  assert.equal(changes.get(a)!.after, RATING_START + 20);
  assert.equal(changes.get(b)!.after, RATING_START - 20);
  assert.equal(ratingOf(a, 'dames', '2031-12').games, 1);
  assert.equal(ratingOf(a, 'dames', '2031-12').wins, 1);
  assert.equal(ratingOf(a, 'awale', '2031-12').rating, RATING_START, 'chaque jeu a son classement');
});

test('deux comptes du même appareil ne se classent pas entre eux', () => {
  const a = newUser();
  const b = newUser();
  const origin = { device: 'tel-1', ip: '1.2.3.4' };
  const changes = rateFinishedGame('dames', [{ userId: a, origin }, { userId: b, origin }], () => 1, DEC);
  assert.equal(changes.size, 0);
  // Une même adresse (opérateur mobile) ne suffit pas à les écarter.
  const c = newUser();
  const d = newUser();
  const shared = rateFinishedGame('dames', [{ userId: c, origin: { device: 'x', ip: '1.2.3.4' } }, { userId: d, origin: { device: 'y', ip: '1.2.3.4' } }], () => 1, DEC);
  assert.equal(shared.size, 2);
});

test('les perdants d’une partie de Ludo ne se classent pas entre eux', () => {
  const [w, l1, l2] = [newUser(), newUser(), newUser()];
  const changes = rateFinishedGame('ludo', [{ userId: w }, { userId: l1 }, { userId: l2 }], (i, j) => (i === 0 ? 1 : j === 0 ? 0 : null), DEC);
  assert.equal(changes.get(l1)!.after, changes.get(l2)!.after);
  assert.ok(changes.get(w)!.after > RATING_START);
});

test('une nouvelle saison repart à mi-chemin du niveau de départ', () => {
  const a = newUser();
  saveRating(a, 'ludo', '2031-11', 1400, true);
  assert.equal(ratingOf(a, 'ludo', '2031-12').rating, 1200);
  assert.equal(ratingOf(a, 'ludo', '2031-12').games, 0);
});

test('fin de saison : pièces Free selon la meilleure ligue, une seule fois, avec assez de parties', () => {
  const a = newUser();
  const b = newUser();
  for (let i = 0; i < SEASON_MIN_GAMES; i++) saveRating(a, 'dames', '2032-01', 1300, true);
  // Retombé en Argent en fin de saison : la récompense suit la meilleure ligue atteinte (Or).
  saveRating(a, 'dames', '2032-01', 1150, false);
  saveRating(b, 'dames', '2032-01', 1500, true);
  const coins = getUser(a)!.profile.coins;
  const feb = Date.UTC(2032, 1, 2);
  payLastSeason(feb);
  const gold = LEAGUES.find((l) => l.id === 'gold')!;
  assert.equal(getUser(a)!.profile.coins, coins + gold.reward);
  assert.deepEqual(seasonRewardsOf(a).map((r) => ({ ...r })), [{ game: 'dames', season: '2032-01', league: 'gold' }]);
  assert.equal(seasonRewardsOf(b).length, 0, 'pas assez de parties');
  payLastSeason(feb + 3_600_000);
  assert.equal(getUser(a)!.profile.coins, coins + gold.reward, 'pas payé deux fois');
});
