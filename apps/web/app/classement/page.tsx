'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useProfile } from '@/lib/profile';
import { BackButton } from '@/components/BackButton';
import { LeagueBadge, LeagueProgress, leagueById } from '@/components/League';
import { GAME_IDS, LEAGUES, type GameId, type LeagueId } from '@ludo/engine';
import { useLang } from '@/lib/i18n';

interface Row {
  rank: number;
  username: string;
  xp: number;
  wins: number;
  level: number;
}

interface Leaderboard {
  players: Row[];
  you: { username: string; rank: number; xp: number; level: number } | null;
}

interface FriendsLeaderboard {
  week: string;
  players: (Row & { weekXp: number })[];
}

interface RankedBoard {
  game: GameId;
  season: string;
  endsAt: number;
  minGames: number;
  players: { rank: number; username: string; rating: number; games: number; wins: number; league: LeagueId }[];
  you: { rating: number; games: number; wins: number; peak: number; rank: number | null; league: LeagueId; peakLeague: LeagueId } | null;
}

type Tab = 'league' | 'friends' | 'world';
const TABS: Tab[] = ['league', 'friends', 'world'];

const MEDALS = ['🥇', '🥈', '🥉'];

function untilMonday(): string {
  const now = new Date();
  const daysLeft = 7 - ((now.getUTCDay() + 6) % 7);
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysLeft);
  const hours = Math.ceil((next - now.getTime()) / 3_600_000);
  return hours >= 24 ? `${Math.floor(hours / 24)} j ${hours % 24} h` : `${hours} h`;
}

function PlayerRow({ row, you, sub, value, unit }: { row: Row; you: boolean; sub: string; value: string; unit: string }) {
  return (
    <li className={`flex items-center gap-3 border-b border-white/5 px-4 py-2.5 last:border-0 ${you ? 'bg-emerald-400/15' : ''}`}>
      <span className="w-8 text-center text-lg font-bold tabular-nums">{MEDALS[row.rank - 1] ?? row.rank}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {row.username}
          {you && <span className="ml-1 text-xs text-emerald-300">(toi)</span>}
        </span>
        <span className="block text-xs text-white/50">{sub}</span>
      </span>
      <span className="text-right">
        <span className="block text-sm font-bold text-sky-300">{value}</span>
        <span className="block text-[11px] text-white/50 tabular-nums">{unit}</span>
      </span>
    </li>
  );
}

function FriendsBoard({ token, username }: { token: string; username: string }) {
  const [data, setData] = useState<FriendsLeaderboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<FriendsLeaderboard>('/leaderboard/friends', { token })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [token]);

  if (error) return <p className="rounded-2xl bg-red-500/20 p-3 text-center text-sm text-red-200">{error}</p>;
  if (!data) return <div className="mx-auto mt-10 size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />;
  const alone = data.players.length <= 1;
  return (
    <>
      <p className="text-center text-xs text-white/60">XP gagnés depuis lundi · nouveau classement dans {untilMonday()}</p>
      <section className="card overflow-hidden">
        <ol>
          {data.players.map((p) => (
            <PlayerRow
              key={p.username}
              row={p}
              you={p.username === username}
              sub={`Niv. ${p.level} · ${p.wins} victoire${p.wins > 1 ? 's' : ''}`}
              value={`${p.weekXp} XP`}
              unit="cette semaine"
            />
          ))}
        </ol>
      </section>
      {alone && (
        <p className="card p-4 text-center text-sm text-white/70">
          Ajoute des amis pour vous mesurer chaque semaine.{' '}
          <Link href="/?tab=friends" className="font-bold text-emerald-300">
            Trouver des amis
          </Link>
        </p>
      )}
    </>
  );
}

const GAME_LABEL: Record<GameId, [string, string]> = { ludo: ['Ludo', 'Ludo'], dames: ['Dames', 'Draughts'], awale: ['Awalé', 'Awalé'] };

function untilSeasonEnd(endsAt: number, t: (fr: string, en: string) => string): string {
  const hours = Math.max(0, Math.ceil((endsAt - Date.now()) / 3_600_000));
  return hours >= 24 ? t(`${Math.floor(hours / 24)} j`, `${Math.floor(hours / 24)} d`) : `${hours} h`;
}

/** This season's ranking of one game: Elo from quick matches without a stake. */
function LeagueBoard({ token, username, game, onGame }: { token?: string; username?: string; game: GameId; onGame: (g: GameId) => void }) {
  const { t } = useLang();
  const [data, setData] = useState<RankedBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    api<RankedBoard>(`/ranked?game=${game}`, { token })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [token, game]);

  return (
    <>
      <div className="flex gap-2">
        {GAME_IDS.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => onGame(g)}
            className={`h-9 flex-1 rounded-full text-sm font-semibold transition ${g === game ? 'bg-white text-slate-900' : 'bg-white/10 text-white/70'}`}
          >
            {t(...GAME_LABEL[g])}
          </button>
        ))}
      </div>
      {error && <p className="rounded-2xl bg-red-500/20 p-3 text-center text-sm text-red-200">{error}</p>}
      {!data && !error && <div className="mx-auto mt-10 size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />}
      {data && (
        <>
          <section className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-white/70">
                {t('Saison', 'Season')} {data.season.split('-').reverse().join('/')} · {t('fin dans', 'ends in')} {untilSeasonEnd(data.endsAt, t)}
              </p>
              {data.you && <LeagueBadge id={data.you.league} />}
            </div>
            {data.you ? (
              <>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {data.you.rating}
                  {data.you.rank && <span className="ml-2 text-base font-semibold text-white/60">#{data.you.rank}</span>}
                </p>
                <div className="mt-2">
                  <LeagueProgress rating={data.you.rating} />
                </div>
                <p className="mt-3 text-[13px] text-white/70">
                  {data.you.games >= data.minGames
                    ? t(
                        `Récompense de fin de saison : ${leagueById(data.you.peakLeague).reward} pièces (meilleure ligue : ${leagueById(data.you.peakLeague).name}).`,
                        `End-of-season reward: ${leagueById(data.you.peakLeague).reward} coins (best league: ${leagueById(data.you.peakLeague).nameEn}).`,
                      )
                    : t(
                        `Joue ${data.minGames - data.you.games} partie${data.minGames - data.you.games > 1 ? 's' : ''} classée${data.minGames - data.you.games > 1 ? 's' : ''} de plus pour gagner une récompense en fin de saison.`,
                        `Play ${data.minGames - data.you.games} more ranked game${data.minGames - data.you.games > 1 ? 's' : ''} to earn an end-of-season reward.`,
                      )}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-white/70">
                {t('Connecte-toi pour avoir ton classement.', 'Sign in to get your ranking.')}
              </p>
            )}
            <p className="mt-3 border-t border-white/10 pt-2 text-[12px] text-white/50">
              {t(
                'Seules les parties rapides sans mise contre de vrais joueurs comptent. Chaque mois, une nouvelle saison commence.',
                'Only quick games without a stake against real players count. A new season starts every month.',
              )}
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {LEAGUES.map((l) => (
                <li key={l.id} className="flex items-center gap-1 text-[11.5px] text-white/60">
                  <LeagueBadge id={l.id} size="sm" /> {l.min > 0 ? `${l.min}+` : ''} · {l.reward}
                </li>
              ))}
            </ul>
          </section>

          <section className="card overflow-hidden">
            {data.players.length === 0 && (
              <p className="p-6 text-center text-white/60">{t('Aucune partie classée cette saison. Lance une partie rapide !', 'No ranked game this season yet. Start a quick game!')}</p>
            )}
            <ol>
              {data.players.map((p) => (
                <li
                  key={p.username}
                  className={`flex items-center gap-3 border-b border-white/5 px-4 py-2.5 last:border-0 ${p.username === username ? 'bg-emerald-400/15' : ''}`}
                >
                  <span className="w-8 text-center text-lg font-bold tabular-nums">{MEDALS[p.rank - 1] ?? p.rank}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.username}</span>
                    <span className="block text-xs text-white/50">
                      {t(`${p.wins}/${p.games} victoires`, `${p.wins}/${p.games} wins`)}
                    </span>
                  </span>
                  <LeagueBadge id={p.league} size="sm" />
                  <span className="w-12 text-right text-sm font-bold tabular-nums text-sky-300">{p.rating}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </>
  );
}

function WorldBoard({ token, username }: { token?: string; username?: string }) {
  const [data, setData] = useState<Leaderboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Leaderboard>('/leaderboard', { token })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [token]);

  if (error) return <p className="rounded-2xl bg-red-500/20 p-3 text-center text-sm text-red-200">{error}</p>;
  if (!data) return <div className="mx-auto mt-10 size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />;
  const youInList = data.you && data.players.some((p) => p.username === data.you!.username);
  return (
    <section className="card overflow-hidden">
      {data.players.length === 0 && <p className="p-6 text-center text-white/60">Personne pour l’instant. Sois le premier !</p>}
      <ol>
        {data.players.map((p) => (
          <PlayerRow
            key={p.username}
            row={p}
            you={p.username === username}
            sub={`${p.wins} victoire${p.wins > 1 ? 's' : ''}`}
            value={`Niv. ${p.level}`}
            unit={`${p.xp} XP`}
          />
        ))}
      </ol>
      {data.you && !youInList && (
        <div className="flex items-center gap-3 border-t border-white/10 bg-emerald-400/15 px-4 py-2.5">
          <span className="w-8 text-center font-bold tabular-nums">{data.you.rank}</span>
          <span className="flex-1 font-semibold">{data.you.username} (toi)</span>
          <span className="text-sm font-bold text-sky-300">Niv. {data.you.level}</span>
        </div>
      )}
    </section>
  );
}

export default function LeaderboardPage() {
  const { session, ready } = useProfile();
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>('league');
  const [game, setGame] = useState<GameId>('ludo');
  // Links like /classement?tab=league&game=dames (from the end of a ranked game).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = TABS.find((x) => x === params.get('tab'));
    if (wanted) setTab(wanted);
    const g = GAME_IDS.find((x) => x === params.get('game'));
    if (g) setGame(g);
  }, []);
  const current: Tab = session || tab === 'league' ? tab : 'world';

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-10">
      <header className="flex items-center gap-3">
        <BackButton href="/ludo" label="Retour à Ludo" text="Ludo" />
        <h1 className="flex-1 text-2xl font-bold">Classement</h1>
      </header>

      {!session && ready && (
        <p className="card p-3 text-center text-sm text-white/70">
          <Link href="/compte" className="font-bold text-emerald-300">
            Crée un compte
          </Link>{' '}
          pour apparaître dans le classement et te mesurer à tes amis.
        </p>
      )}

      {session && (
        <div role="tablist" className="grid grid-cols-3 gap-1 rounded-full bg-white/10 p-1">
          {(
            [
              ['league', t('Ligue', 'League')],
              ['friends', t('Amis', 'Friends')],
              ['world', t('Monde', 'World')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={current === id}
              onClick={() => setTab(id)}
              className={`h-10 rounded-full text-sm font-semibold transition ${current === id ? 'bg-emerald-400 text-slate-900' : 'text-white/70'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {ready &&
        (current === 'league' ? (
          <LeagueBoard token={session?.token} username={session?.username} game={game} onGame={setGame} />
        ) : current === 'friends' && session ? (
          <FriendsBoard token={session.token} username={session.username} />
        ) : (
          <WorldBoard token={session?.token} username={session?.username} />
        ))}
    </main>
  );
}
