import { describe, expect, it } from 'vitest';
import {
  FINISHED,
  GUEST_IMPORT_MAX_LEVEL,
  GUEST_IMPORT_MAX_VALUE,
  HOME_COLUMN_START,
  MIN_ROLLS_FOR_FORFEIT_WIN,
  SHOP_PRICES,
  importGuestProfile,
  applyMove,
  buyItem,
  claimLoginBonus,
  completeTutorial,
  createGame,
  dailyChallenges,
  forfeit,
  gameResult,
  levelInfo,
  newProfile,
  type Profile,
  normalizeProfile,
  nextLoginStreak,
  recordDraughtsGame,
  recordGame,
  rollDice,
  weekOf,
  weeklyQuests,
  setAppearance,
  type GameState,
} from './index';

const duel = [
  { color: 'red' as const, name: 'Rouge' },
  { color: 'yellow' as const, name: 'Jaune' },
];
const hardBot = () => ({ kind: 'bot', level: 'hard' }) as const;
const DAY = '2026-10-07';

function redWins(): GameState {
  const g = createGame(duel);
  const ready: GameState = { ...g, pawns: { ...g.pawns, red: [FINISHED, FINISHED, FINISHED, HOME_COLUMN_START + 3] } };
  return applyMove(rollDice(ready, 2), 3);
}

describe('progression', () => {
  it('niveaux', () => {
    expect(levelInfo(0)).toEqual({ level: 1, current: 0, needed: 100 });
    expect(levelInfo(100).level).toBe(2);
    expect(levelInfo(299).level).toBe(2);
    expect(levelInfo(300)).toEqual({ level: 3, current: 0, needed: 300 });
  });

  it("une victoire rapporte pièces, XP, badge et n'est comptée qu'une fois", () => {
    const result = gameResult(redWins(), 'red', hardBot, false)!;
    expect(result).toMatchObject({ won: true, pawnsHome: 4, beatHardBot: true, flawless: true });

    const first = recordGame(newProfile(), result, DAY)!;
    expect(first.profile.stats).toMatchObject({ games: 1, wins: 1, hardWins: 1, winStreak: 1, pawnsHome: 4 });
    expect(first.summary.reward!.total).toBe(70);
    expect(first.summary.achievements.map((a) => a.id)).toEqual(
      expect.arrayContaining(['first_win', 'hard_win', 'flawless']),
    );
    expect(first.profile.coins).toBe(first.summary.coins);
    expect(first.summary.xp).toBe(50);
    expect(recordGame(first.profile, result, DAY)).toBeNull();
  });

  it('une victoire en ligne ne compte comme telle que face à un humain', () => {
    expect(gameResult(redWins(), 'red', hardBot, true)!.online).toBe(false);
    expect(gameResult(redWins(), 'red', () => ({ kind: 'human', online: true }), true)!.online).toBe(true);
  });

  it('une défaite compte la partie et casse la série', () => {
    const lost = gameResult(redWins(), 'yellow', hardBot, false)!;
    const p = { ...newProfile(), stats: { ...newProfile().stats, winStreak: 4 } };
    const { profile, summary } = recordGame(p, lost, DAY)!;
    expect(profile.stats.games).toBe(1);
    expect(profile.stats.winStreak).toBe(0);
    expect(summary.reward).toBeNull();
  });

  it('les défis du jour avancent et paient une seule fois', () => {
    const challenges = dailyChallenges(DAY);
    expect(challenges).toHaveLength(3);
    expect(new Set(challenges.map((c) => c.id)).size).toBe(3);
    expect(dailyChallenges(DAY)).toEqual(challenges);

    let profile = newProfile();
    let paid = 0;
    for (let i = 0; i < 5; i++) {
      const g = { ...redWins(), id: `g${i}` };
      const res = recordGame(profile, gameResult(g, 'red', hardBot, true)!, DAY)!;
      profile = res.profile;
      paid += res.summary.challenges.length;
    }
    expect(profile.daily.done.length).toBeGreaterThan(0);
    expect(paid).toBe(profile.daily.done.length);
    const tomorrow = recordGame(profile, gameResult({ ...redWins(), id: 'next' }, 'red', hardBot, true)!, '2026-10-08')!;
    expect(tomorrow.profile.daily.day).toBe('2026-10-08');
  });

  it('bonus de connexion avec série sur 7 jours', () => {
    let p = newProfile();
    const days = ['2026-10-01', '2026-10-02', '2026-10-03'];
    const coins = days.map((d) => {
      const r = claimLoginBonus(p, d);
      p = r.profile;
      return r.coins;
    });
    expect(coins).toEqual([20, 30, 40]);
    expect(() => claimLoginBonus(p, '2026-10-03')).toThrow();
    expect(nextLoginStreak(p, '2026-10-06')).toBe(1);
  });

  it('un gel de série sauve la série après un jour manqué', () => {
    let p = newProfile();
    expect(p.login.freezes).toBe(1);
    p = claimLoginBonus(p, '2026-10-01').profile;
    p = claimLoginBonus(p, '2026-10-02').profile;
    // 10-03 manqué : le gel garde la série.
    expect(nextLoginStreak(p, '2026-10-04')).toBe(3);
    const r = claimLoginBonus(p, '2026-10-04');
    expect(r.streak).toBe(3);
    expect(r.freezesUsed).toBe(1);
    expect(r.profile.login.freezes).toBe(0);
    // Plus de gel : un nouveau jour manqué casse la série.
    expect(nextLoginStreak(r.profile, '2026-10-06')).toBe(1);
  });

  it('deux jours manqués avec un seul gel cassent la série', () => {
    let p = newProfile();
    p = claimLoginBonus(p, '2026-10-01').profile;
    expect(nextLoginStreak(p, '2026-10-04')).toBe(1);
    expect(claimLoginBonus(p, '2026-10-04').freezesUsed).toBe(0);
  });

  it('chaque 7e jour d’affilée rapporte un gel, jusqu’à 2', () => {
    let p: Profile = { ...newProfile(), login: { lastDay: null, streak: 0, freezes: 0 } };
    for (let d = 1; d <= 14; d++) {
      const r = claimLoginBonus(p, `2026-10-${String(d).padStart(2, '0')}`);
      expect(r.freezeEarned).toBe(d === 7 || d === 14);
      p = r.profile;
    }
    expect(p.login.freezes).toBe(2);
    for (let d = 15; d <= 21; d++) p = claimLoginBonus(p, `2026-10-${d}`).profile;
    expect(p.login.freezes).toBe(2);
  });

  it('boutique et apparence', () => {
    const rich = { ...newProfile(), coins: 500 };
    expect(() => buyItem(newProfile(), 'pawn:crown')).toThrow(/manque 400/);
    const bought = buyItem(rich, 'pawn:crown');
    expect(bought.coins).toBe(100);
    expect(buyItem(bought, 'pawn:crown')).toBe(bought);
    expect(setAppearance(bought, { pawn: 'crown' }).appearance.pawn).toBe('crown');
    expect(() => setAppearance(rich, { board: 'neon' })).toThrow();
    expect(() => setAppearance(rich, { board: 'nope' })).toThrow();
  });

  it('tutoriel une seule fois', () => {
    const done = completeTutorial(newProfile())!;
    expect(done.summary.achievements[0]).toEqual({ id: 'tutorial', coins: 50 });
    expect(completeTutorial(done.profile)).toBeNull();
  });

  it('profil corrompu réparé', () => {
    const p = normalizeProfile({ coins: -5, xp: 'x', owned: ['pawn:crown', 'hack'], stats: { wins: 3.7 } });
    expect(p.coins).toBe(0);
    expect(p.xp).toBe(0);
    expect(p.owned).toEqual(['pawn:crown']);
    expect(p.stats.wins).toBe(3);
  });

  it('victoire par abandon sans pions rentrés', () => {
    const played = { ...createGame(duel), rollId: MIN_ROLLS_FOR_FORFEIT_WIN };
    const r = gameResult(forfeit(played, 'yellow'), 'red', () => ({ kind: 'human', online: true }), true)!;
    expect(r).toMatchObject({ won: true, pawnsHome: 0, flawless: false });
  });

  it("un abandon dès le début ne rapporte rien", () => {
    expect(gameResult(forfeit(createGame(duel), 'yellow'), 'red', hardBot, true)).toBeNull();
  });

  it('import invité borné et cohérent', () => {
    const p = importGuestProfile({
      coins: 999999,
      xp: 1e12,
      owned: Object.keys(SHOP_PRICES),
      appearance: { pawn: 'crown', board: 'x'.repeat(500) },
      stats: { games: 1e6, wins: 1e6, captures: 1e6, hardWins: 50 },
      achievements: ['first_win', 'games_100', 'level_10', 'inconnu'],
    });
    const value = p.coins + p.owned.reduce((s, i) => s + SHOP_PRICES[i], 0);
    expect(value).toBeLessThanOrEqual(GUEST_IMPORT_MAX_VALUE);
    expect(levelInfo(p.xp).level).toBe(GUEST_IMPORT_MAX_LEVEL);
    expect(p.stats.games).toBe(p.xp / 20);
    expect(p.stats.wins).toBeLessThanOrEqual(p.stats.games);
    expect(p.achievements).toEqual(expect.arrayContaining(['first_win', 'wins_10', 'wins_50', 'hard_win']));
    expect(p.achievements).not.toContain('games_100');
    const next = recordGame(p, gameResult({ ...redWins(), id: 'after-import' }, 'red', hardBot, false)!, DAY)!;
    expect(next.summary.achievements.map((a) => a.id)).not.toContain('wins_50');
    expect(p.appearance.board).toBe('classic');
    if (!p.owned.includes('pawn:crown')) expect(p.appearance.pawn).toBe('board');
  });
});

describe('weekly quests', () => {
  it('resets on Monday (UTC)', () => {
    expect(weekOf('2026-10-05')).toBe('2026-10-05');
    expect(weekOf('2026-10-09')).toBe('2026-10-05');
    expect(weekOf('2026-10-11')).toBe('2026-10-05');
    expect(weekOf('2026-10-12')).toBe('2026-10-12');
  });

  it('picks three distinct quests, the same all week', () => {
    const quests = weeklyQuests('2026-10-05');
    expect(quests).toHaveLength(3);
    expect(new Set(quests.map((q) => q.id)).size).toBe(3);
    expect(weeklyQuests('2026-10-05').map((q) => q.id)).toEqual(quests.map((q) => q.id));
  });

  it('counts draughts games and pays a quest once', () => {
    let week = '';
    for (let d = 0; d < 400 && !week; d += 7) {
      const day = new Date(Date.UTC(2026, 0, 5 + d)).toISOString().slice(0, 10);
      if (weeklyQuests(day).some((q) => q.id === 'w_dames5')) week = day;
    }
    expect(week).not.toBe('');
    let p = newProfile();
    let paid = 0;
    for (let i = 0; i < 7; i++) {
      const r = recordDraughtsGame(p, { gameId: `d${i}`, won: false, captures: 0, online: true }, week)!;
      paid += r.summary.quests.filter((q) => q.id === 'w_dames5').length;
      p = r.profile;
    }
    expect(paid).toBe(1);
    expect(p.weekly.done).toContain('w_dames5');
    expect(recordDraughtsGame(p, { gameId: 'd0', won: true, captures: 0, online: true }, week)).toBeNull();
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).weekly).toEqual(p.weekly);
  });

  it('les parties de dames et d’awalé font avancer les défis du jour communs à tous les jeux', () => {
    let day = '';
    for (let d = 0; d < 60 && !day; d++) {
      const candidate = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
      const ids = dailyChallenges(candidate).map((c) => c.id);
      if (ids.includes('play3') && !ids.includes('home8')) day = candidate;
    }
    expect(day).not.toBe('');
    let p = newProfile();
    p = recordDraughtsGame(p, { gameId: 'a1', won: false, captures: 30, online: false, kind: 'awale' }, day)!.profile;
    p = recordDraughtsGame(p, { gameId: 'a2', won: false, captures: 0, online: false, kind: 'dames' }, day)!.profile;
    const r = recordDraughtsGame(p, { gameId: 'a3', won: false, captures: 0, online: false, kind: 'dames' }, day)!;
    expect(r.summary.challenges.map((c) => c.id)).toContain('play3');
    expect(r.profile.daily.done).toContain('play3');
    // Les graines de l'awalé ne comptent pas comme captures.
    expect(r.profile.daily.progress.capture5 ?? 0).toBe(0);
  });
});
