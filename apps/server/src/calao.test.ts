/**
 * Calao: Premium bets against the platform on a flight that ends at a crash point drawn in advance.
 * Run with: npm test -w @ludo/server
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calaoTimeTo, normalizeProfile, type CalaoBetView, type CalaoRoundView } from '@ludo/engine';
import { CalaoError, CalaoGame, saveCalaoConfig } from './calao';
import {
  calaoStats,
  confirmAdult,
  confirmDeposit,
  createUser,
  getWallet,
  openDeposit,
  refundOpenCalaoBets,
} from './db';

let count = 0;
function player(balance = 10_000, adult = true) {
  count += 1;
  const id = createUser(`calao${count}`, 'x', normalizeProfile({})).id;
  if (adult) confirmAdult(id, '');
  if (balance) {
    const reference = `calao-dep-${id}`;
    openDeposit(reference, id, balance, `77${id}`);
    assert.ok(confirmDeposit(reference, `wave-${reference}`));
  }
  return { id, name: `calao${count}` };
}

function setup(crash: number) {
  let now = 1_000_000;
  const rounds: CalaoRoundView[] = [];
  const bets: CalaoBetView[][] = [];
  const game = new CalaoGame({ round: (v) => rounds.push(v), bets: (_, b) => bets.push(b) }, () => now);
  (game as unknown as { round: { crash: number } }).round.crash = crash;
  game.openBets();
  return {
    game,
    rounds,
    bets,
    at: (ms: number) => {
      now = rounds.find((r) => r.phase === 'flying')!.takeOffAt + ms;
    },
    later: (ms: number) => {
      now += ms;
    },
  };
}

saveCalaoConfig({ enabled: true, minBet: 100, maxBet: 50_000, maxPayout: 1_000_000, houseEdge: 0.03 });

test('une mise encaissée paie la mise × le multiplicateur atteint', () => {
  const p = player();
  const { game, at } = setup(5);
  game.bet(p.id, p.name, { slot: 0, stake: 1_000, auto: null });
  assert.equal(getWallet(p.id).premium, 9_000);
  game.takeOff();
  at(calaoTimeTo(2));
  const { multiplier, payout } = game.cashOut(p.id, 0);
  assert.equal(multiplier, 2);
  assert.equal(payout, 2_000);
  assert.equal(getWallet(p.id).premium, 11_000);
  assert.throws(() => game.cashOut(p.id, 0), CalaoError);
});

test('une mise encore en vol au départ du calao est perdue', () => {
  const p = player();
  const { game, at, rounds } = setup(1.8);
  game.bet(p.id, p.name, { slot: 1, stake: 500, auto: null });
  game.takeOff();
  at(calaoTimeTo(1.8));
  assert.throws(() => game.cashOut(p.id, 1), /Trop tard/);
  const last = rounds.at(-1)!;
  assert.equal(last.phase, 'crashed');
  assert.equal(last.crash, 1.8);
  assert.ok(last.seed);
  assert.equal(getWallet(p.id).premium, 9_500);
  // Lost for good: a restart gives nothing back.
  refundOpenCalaoBets();
  assert.equal(getWallet(p.id).premium, 9_500);
});

test('l’encaissement automatique paie au multiplicateur choisi, même entre deux vérifications', () => {
  const a = player();
  const b = player();
  const { game, at } = setup(3);
  game.bet(a.id, a.name, { slot: 0, stake: 1_000, auto: 2.5 });
  game.bet(b.id, b.name, { slot: 0, stake: 1_000, auto: 3 });
  game.takeOff();
  at(calaoTimeTo(3) + 5);
  game.tick();
  assert.equal(getWallet(a.id).premium, 9_000 + 2_500);
  // Cash-out exactly at the crash point wins.
  assert.equal(getWallet(b.id).premium, 9_000 + 3_000);
});

test('le gain d’une mise est plafonné et encaissé tout seul au plafond', () => {
  saveCalaoConfig({ enabled: true, minBet: 100, maxBet: 50_000, maxPayout: 100_000, houseEdge: 0.03 });
  const p = player(50_000);
  const { game, at } = setup(50);
  game.bet(p.id, p.name, { slot: 0, stake: 10_000, auto: null });
  game.takeOff();
  at(calaoTimeTo(10));
  game.tick();
  assert.equal(getWallet(p.id).premium, 40_000 + 100_000);
  saveCalaoConfig({ enabled: true, minBet: 100, maxBet: 50_000, maxPayout: 1_000_000, houseEdge: 0.03 });
});

test('une mise peut être annulée avant le décollage, pas après', () => {
  const p = player();
  const { game } = setup(2);
  game.bet(p.id, p.name, { slot: 0, stake: 700, auto: null });
  game.cancel(p.id, 0);
  assert.equal(getWallet(p.id).premium, 10_000);
  game.bet(p.id, p.name, { slot: 0, stake: 700, auto: null });
  game.takeOff();
  assert.throws(() => game.cancel(p.id, 0), CalaoError);
});

test('les mises sont refusées hors limites, sans solde, sans majorité ou pendant le vol', () => {
  const p = player(500);
  const minor = player(0, false);
  const { game } = setup(2);
  assert.throws(() => game.bet(p.id, p.name, { slot: 0, stake: 50, auto: null }), /entre/);
  assert.throws(() => game.bet(p.id, p.name, { slot: 0, stake: 1_000, auto: null }), /insuffisant/);
  assert.throws(() => game.bet(p.id, p.name, { slot: 2, stake: 100, auto: null }), CalaoError);
  assert.throws(() => game.bet(p.id, p.name, { slot: 0, stake: 100, auto: 0.5 }), /automatique/);
  assert.throws(() => game.bet(minor.id, minor.name, { slot: 0, stake: 100, auto: null }), /18 ans/);
  game.bet(p.id, p.name, { slot: 0, stake: 100, auto: null });
  assert.throws(() => game.bet(p.id, p.name, { slot: 0, stake: 100, auto: null }), /déjà misé/);
  game.takeOff();
  assert.throws(() => game.bet(p.id, p.name, { slot: 1, stake: 100, auto: null }), /envolé/);
});

test('un redémarrage rend les mises encore en l’air', () => {
  const p = player();
  const { game } = setup(2);
  game.bet(p.id, p.name, { slot: 0, stake: 2_000, auto: null });
  game.takeOff();
  assert.equal(getWallet(p.id).premium, 8_000);
  assert.ok(refundOpenCalaoBets() >= 1);
  assert.equal(getWallet(p.id).premium, 10_000);
});

test('le résultat de la maison est la somme des mises moins les gains', () => {
  const stats = calaoStats(0);
  assert.equal(stats.house, stats.wagered - stats.paid);
  assert.ok(stats.bets > 0);
});

test('à 1,00× le calao s’envole dès le décollage : personne ne peut encaisser', () => {
  const p = player();
  const { game, rounds } = setup(1);
  game.bet(p.id, p.name, { slot: 0, stake: 1_000, auto: 1.01 });
  game.takeOff();
  const last = rounds.at(-1)!;
  assert.equal(last.phase, 'crashed');
  assert.equal(last.crash, 1);
  assert.throws(() => game.cashOut(p.id, 0), /Trop tard/);
  assert.equal(getWallet(p.id).premium, 9_000);
});
