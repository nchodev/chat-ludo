/**
 * Retention figures of the admin: active players, D1/D7/D30, weekly cohorts, churn.
 * Run with: npm test -w @ludo/server
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProfile } from '@ludo/engine';
import { countGameDay, createUser, recordActivity, retentionStats } from './db';

const DAY = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
let count = 0;

/** A player who signed up `ago` days before `now` (their sign-up day counts as active). */
function signedUp(now: number, ago: number) {
  const at = now - ago * DAY;
  const realNow = Date.now;
  Date.now = () => at;
  try {
    const user = createUser(`retenu${++count}`, 'x', normalizeProfile({}));
    recordActivity(user.id, day(at));
    return user.id;
  } finally {
    Date.now = realNow;
  }
}

test('joueurs actifs, rétention J1/J7 et joueurs à risque', () => {
  const now = Date.UTC(2030, 5, 20, 12);
  // Trois inscrits il y a 10 jours : un revient à J1, un à J1 et J7, un jamais.
  const a = signedUp(now, 10);
  const b = signedUp(now, 10);
  signedUp(now, 10);
  recordActivity(a, day(now - 9 * DAY));
  recordActivity(b, day(now - 9 * DAY));
  recordActivity(b, day(now - 3 * DAY));
  // Un joueur actif aujourd'hui, avec deux parties.
  const c = signedUp(now, 1);
  recordActivity(c, day(now));
  countGameDay(c, day(now));
  countGameDay(c, day(now));

  const stats = retentionStats(now);
  assert.equal(stats.active.dau, 1);
  assert.equal(stats.active.wau, 2, 'b il y a 3 jours, c aujourd’hui');
  const d1 = stats.retention.find((r) => r.day === 1)!;
  // Éligibles à J1 : les 3 inscrits d'il y a 10 jours ; c, inscrit hier, attend la fin d'aujourd'hui.
  assert.equal(d1.eligible, 3);
  assert.equal(d1.returned, 2);
  const d7 = stats.retention.find((r) => r.day === 7)!;
  assert.equal(d7.eligible, 3);
  assert.equal(d7.returned, 1);
  assert.equal(stats.byDay.at(-1)!.games, 2);
  assert.equal(stats.byDay.at(-1)!.day, day(now));
  // a et le 3e ne sont pas revenus depuis plus de 7 jours.
  assert.equal(stats.churn.atRisk, 2);

  const cohort = stats.cohorts.find((c) => c.size === 3)!;
  assert.equal(cohort.weeks[0], 1, 'la semaine d’inscription compte tout le monde');
  assert.equal(cohort.weeks[1], 1 / 3, 'seul b revient la semaine suivante');
  assert.equal(cohort.weeks[2], null, 'semaine pas encore commencée');
});
