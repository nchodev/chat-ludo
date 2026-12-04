'use client';

import { Icon } from '@/components/Icons';
import { ErrorBox, Loading, PageHeader, StatCard } from '@/components/ui';
import { useAdminData } from '@/lib/api';
import { day as dayLabel, fmt } from '@/lib/format';

interface RetentionStats {
  trackingSince: number;
  today: string;
  active: { dau: number; wau: number; mau: number; avgDau7: number; stickiness: number };
  byDay: { day: string; active: number; newPlayers: number; games: number }[];
  retention: { day: number; eligible: number; returned: number; rate: number }[];
  cohorts: { week: string; size: number; weeks: (number | null)[] }[];
  games: { perActivePlayerDay: number; last30: number };
  engagement: {
    activePlayers: number;
    withPush: number;
    withFriend: number;
    streak7: number;
    dailyRemindersOff: number;
    friendRemindersOff: number;
  };
  churn: { atRisk: number; dormant: number };
}

const pct = (rate: number) => `${Math.round(rate * 100)} %`;
const share = (n: number, of: number) => (of ? pct(n / of) : '—');
const shortDay = (day: string) => day.slice(5).split('-').reverse().join('/');

/** Rough figures for casual mobile games, to read the numbers against. */
const BENCHMARK: Record<number, { good: number; label: string }> = {
  1: { good: 0.35, label: 'repère : 35 % et plus' },
  7: { good: 0.15, label: 'repère : 15 % et plus' },
  30: { good: 0.06, label: 'repère : 6 % et plus' },
};

export default function RetentionPage() {
  const { data, error, loading, reload } = useAdminData<RetentionStats>('/admin/retention', 60_000);

  return (
    <>
      <PageHeader
        title="Rétention"
        subtitle={
          data
            ? `Jours d’activité enregistrés depuis le ${dayLabel(data.trackingSince)} ; avant, reconstitués à partir des inscriptions, pièces et messages (approximatif). Jours en UTC.`
            : 'Qui revient jouer, et combien de temps'
        }
        actions={
          <button type="button" className="btn btn-tonal" onClick={reload}>
            <Icon.Refresh size={18} />
            Actualiser
          </button>
        }
      />
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && !data ? <Loading /> : data && <Content data={data} />}
    </>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <h2 className="mb-3 text-[13px] font-medium tracking-wide text-muted uppercase">{children}</h2>;
}

function Content({ data }: { data: RetentionStats }) {
  const { active, engagement: e, churn } = data;
  return (
    <div className="flex flex-col gap-6">
      <section>
        <SectionTitle>Joueurs actifs</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={<Icon.People />} label="Aujourd’hui (DAU)" value={fmt(active.dau)} detail={`Moyenne 7 j : ${fmt(Math.round(active.avgDau7))}`} />
          <StatCard icon={<Icon.People />} label="7 jours (WAU)" value={fmt(active.wau)} detail="Joueurs venus au moins une fois" tone="info" />
          <StatCard icon={<Icon.People />} label="30 jours (MAU)" value={fmt(active.mau)} detail="Joueurs venus au moins une fois" tone="info" />
          <StatCard
            icon={<Icon.Insights />}
            label="Fidélité (DAU / MAU)"
            value={pct(active.stickiness)}
            detail="Part des joueurs du mois qui viennent chaque jour · repère : 20 % et plus"
            tone={active.stickiness >= 0.2 ? 'accent' : 'warn'}
          />
        </div>
      </section>

      <section>
        <SectionTitle>Rétention après l’inscription (inscrits des 90 derniers jours)</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-3">
          {data.retention.map((r) => {
            const bench = BENCHMARK[r.day];
            return (
              <StatCard
                key={r.day}
                icon={<Icon.History />}
                label={`Revenus à J${r.day}`}
                value={r.eligible ? pct(r.rate) : '—'}
                detail={
                  r.eligible
                    ? `${fmt(r.returned)} sur ${fmt(r.eligible)} inscrits · ${bench.label}`
                    : `Pas encore d’inscrits d’il y a ${r.day} jour${r.day > 1 ? 's' : ''}`
                }
                tone={!r.eligible ? 'info' : r.rate >= bench.good ? 'accent' : 'danger'}
              />
            );
          })}
        </div>
      </section>

      <ActivityChart days={data.byDay} />

      <section>
        <SectionTitle>Cohortes par semaine d’inscription</SectionTitle>
        <CohortTable cohorts={data.cohorts} />
      </section>

      <section>
        <SectionTitle>Engagement des joueurs actifs (30 jours)</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={<Icon.Trophy />}
            label="Parties par joueur et par jour"
            value={data.games.perActivePlayerDay.toFixed(1)}
            detail={`${fmt(data.games.last30)} parties sur 30 jours`}
            tone="info"
          />
          <StatCard
            icon={<Icon.Bell />}
            label="Notifications activées"
            value={share(e.withPush, e.activePlayers)}
            detail={`${fmt(e.withPush)} joueurs · rappel des défis coupé : ${fmt(e.dailyRemindersOff)} · amis en ligne coupé : ${fmt(e.friendRemindersOff)}`}
            tone="warn"
          />
          <StatCard
            icon={<Icon.Chat />}
            label="Ont au moins un ami"
            value={share(e.withFriend, e.activePlayers)}
            detail={`${fmt(e.withFriend)} joueurs · les joueurs avec des amis reviennent plus`}
          />
          <StatCard
            icon={<Icon.Gift />}
            label="Série de 7 jours et plus"
            value={share(e.streak7, e.activePlayers)}
            detail={`${fmt(e.streak7)} joueurs avec une série de connexion en cours`}
            tone="accent"
          />
        </div>
      </section>

      <section>
        <SectionTitle>Joueurs qui décrochent</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatCard
            icon={<Icon.Flag />}
            label="À risque"
            value={fmt(churn.atRisk)}
            detail="Venus dans les 30 derniers jours, mais pas depuis 7 jours"
            tone="warn"
          />
          <StatCard icon={<Icon.Block />} label="Partis" value={fmt(churn.dormant)} detail="Pas revenus depuis plus de 30 jours" tone="danger" />
        </div>
      </section>
    </div>
  );
}

function ActivityChart({ days }: { days: RetentionStats['byDay'] }) {
  const max = Math.max(1, ...days.map((d) => d.active));
  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] font-medium tracking-wide text-muted uppercase">Joueurs actifs par jour · 30 jours</p>
        <div className="flex gap-3 text-[12px] text-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-accent" /> Revenus
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-warn" /> Nouveaux inscrits
          </span>
        </div>
      </div>
      <div className="mt-3 flex h-40 items-end gap-1">
        {days.map((d) => {
          const fresh = Math.min(d.newPlayers, d.active);
          return (
            <div
              key={d.day}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${shortDay(d.day)} : ${fmt(d.active)} actifs dont ${fmt(d.newPlayers)} nouveaux · ${fmt(d.games)} parties`}
            >
              <span className="w-full rounded-t-sm bg-accent/80" style={{ height: `${((d.active - fresh) / max) * 100}%` }} />
              <span className="w-full bg-warn/80" style={{ height: `${(fresh / max) * 100}%`, minHeight: d.active ? 2 : 1 }} />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted">
        <span>{shortDay(days[0]?.day ?? '')}</span>
        <span>Aujourd’hui (en cours)</span>
      </div>
    </section>
  );
}

function CohortTable({ cohorts }: { cohorts: RetentionStats['cohorts'] }) {
  const weeks = cohorts[0]?.weeks.length ?? 0;
  return (
    <div className="card overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Semaine du</th>
            <th className="text-right">Inscrits</th>
            {Array.from({ length: weeks }, (_, k) => (
              <th key={k} className="text-center">
                S{k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((c) => (
            <tr key={c.week}>
              <td className="whitespace-nowrap">{shortDay(c.week)}</td>
              <td className="text-right tabular-nums">{fmt(c.size)}</td>
              {c.weeks.map((rate, k) => (
                <td key={k} className="!px-1 !py-1 text-center">
                  {rate === null ? (
                    <span className="text-muted/50">·</span>
                  ) : (
                    <span
                      className="block rounded-md px-1.5 py-1.5 tabular-nums"
                      style={{ backgroundColor: `rgba(0, 168, 132, ${0.08 + rate * 0.72})`, color: rate > 0.5 ? '#0b141a' : undefined }}
                    >
                      {pct(rate)}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-3 py-2 text-[12px] text-muted">
        S0 : la semaine de l’inscription. S1, S2… : part des inscrits revenus au moins une fois dans la semaine suivante, et ainsi de suite.
      </p>
    </div>
  );
}
