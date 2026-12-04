import { describe, expect, it } from 'vitest';
import { RATING_START, carryOver, expectedScore, leagueOf, nextLeague, previousSeason, rateGame, seasonEnd, seasonOf } from './rating';

describe('classement Elo', () => {
  it('deux joueurs égaux : le gagnant prend ce que le perdant perd', () => {
    const [a, b] = rateGame([{ rating: 1000, games: 30 }, { rating: 1000, games: 30 }], [{ a: 0, b: 1, score: 1 }]);
    expect(a).toBe(1012);
    expect(b).toBe(988);
  });

  it('battre plus fort rapporte plus que battre plus faible', () => {
    const [up] = rateGame([{ rating: 1000, games: 30 }, { rating: 1300, games: 30 }], [{ a: 0, b: 1, score: 1 }]);
    const [down] = rateGame([{ rating: 1300, games: 30 }, { rating: 1000, games: 30 }], [{ a: 0, b: 1, score: 1 }]);
    expect(up - 1000).toBeGreaterThan(down - 1300);
    expect(expectedScore(1000, 1000)).toBe(0.5);
  });

  it('un nul entre égaux ne change rien', () => {
    expect(rateGame([{ rating: 1100, games: 30 }, { rating: 1100, games: 30 }], [{ a: 0, b: 1, score: 0.5 }])).toEqual([1100, 1100]);
  });

  it('les nouveaux bougent plus vite', () => {
    const [fresh] = rateGame([{ rating: 1000, games: 0 }, { rating: 1000, games: 30 }], [{ a: 0, b: 1, score: 1 }]);
    expect(fresh).toBe(1020);
  });

  it('Ludo à 4 : le gagnant partage sa mise entre ses trois adversaires', () => {
    const players = [0, 1, 2, 3].map(() => ({ rating: 1000, games: 30 }));
    const after = rateGame(players, [1, 2, 3].map((b) => ({ a: 0, b, score: 1 as const })));
    expect(after[0]).toBe(1012);
    expect(after.slice(1)).toEqual([996, 996, 996]);
  });

  it('ligues et saisons', () => {
    expect(leagueOf(RATING_START).id).toBe('bronze');
    expect(leagueOf(1250).id).toBe('gold');
    expect(leagueOf(2000).id).toBe('master');
    expect(nextLeague(1000)?.id).toBe('silver');
    expect(nextLeague(1600)).toBeNull();
    expect(seasonOf('2026-12-03')).toBe('2026-12');
    expect(previousSeason('2027-01')).toBe('2026-12');
    expect(seasonEnd('2026-12')).toBe(Date.UTC(2027, 0, 1));
    expect(carryOver(1400)).toBe(1200);
    expect(carryOver(800)).toBe(900);
  });
});
