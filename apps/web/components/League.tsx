'use client';

import Link from 'next/link';
import { LEAGUES, nextLeague, type LeagueId, type RatingChange } from '@ludo/engine';
import { useLang } from '@/lib/i18n';
import { Icon } from './Icons';

export function leagueById(id: LeagueId) {
  return LEAGUES.find((l) => l.id === id) ?? LEAGUES[0];
}

/** A league's shield, in its color. */
export function LeagueBadge({ id, size = 'md' }: { id: LeagueId; size?: 'sm' | 'md' }) {
  const { t } = useLang();
  const league = leagueById(id);
  const small = size === 'sm';
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-semibold ${small ? 'px-2 py-0.5 text-[11.5px]' : 'px-2.5 py-1 text-[13px]'}`}
      style={{ backgroundColor: `${league.color}26`, color: league.color }}
    >
      <Icon.Shield size={small ? 13 : 15} />
      {t(league.name, league.nameEn)}
    </span>
  );
}

/** Progress from the current league to the next one. */
export function LeagueProgress({ rating }: { rating: number }) {
  const { t } = useLang();
  const next = nextLeague(rating);
  if (!next) return <p className="text-[12.5px] text-white/60">{t('Ligue la plus haute atteinte !', 'Top league reached!')}</p>;
  const current = [...LEAGUES].reverse().find((l) => l.min <= rating) ?? LEAGUES[0];
  const span = next.min - current.min;
  const value = Math.max(0, Math.min(1, (rating - current.min) / span));
  return (
    <div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{ width: `${value * 100}%`, backgroundColor: next.color }} />
      </div>
      <p className="mt-1 text-[12px] text-white/60">
        {t(`${next.min - rating} points avant ${next.name}`, `${next.min - rating} points to ${next.nameEn}`)}
      </p>
    </div>
  );
}

/** "+18 Elo", shown at the end of a ranked game. */
export function RatingResult({ change }: { change: RatingChange }) {
  const { t } = useLang();
  const delta = change.after - change.before;
  const promoted = change.leagueBefore && leagueById(change.league).min > leagueById(change.leagueBefore).min;
  const relegated = change.leagueBefore && !promoted;
  return (
    <Link href={`/classement?tab=league&game=${change.game}`} className="mt-3 block rounded-2xl bg-white/5 px-3 py-2.5 text-left ring-1 ring-white/10">
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[13px] text-white/70">
          {t('Classement', 'Ranking')} <LeagueBadge id={change.league} size="sm" />
        </span>
        <span className={`text-[15px] font-bold tabular-nums ${delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-red-300' : 'text-white/60'}`}>
          {delta > 0 ? `+${delta}` : delta} · {change.after}
        </span>
      </span>
      {promoted && (
        <span className="mt-1 block text-[13px] font-semibold text-emerald-300">
          {t(`Promu en ${leagueById(change.league).name} !`, `Promoted to ${leagueById(change.league).nameEn}!`)}
        </span>
      )}
      {relegated && (
        <span className="mt-1 block text-[12.5px] text-white/60">
          {t(`Redescendu en ${leagueById(change.league).name}`, `Back down to ${leagueById(change.league).nameEn}`)}
        </span>
      )}
    </Link>
  );
}
