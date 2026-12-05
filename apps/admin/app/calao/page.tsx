'use client';

import { CALAO_EDGE_BOUNDS, type CalaoConfig, type CalaoPastRound, type CalaoPhase } from '@ludo/engine';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icons';
import { Amount, Badge, Dialog, ErrorBox, Loading, PageHeader, StatCard } from '@/components/ui';
import { adminApi, useAdminData } from '@/lib/api';

interface Stats {
  rounds: number;
  bets: number;
  players: number;
  wagered: number;
  paid: number;
  house: number;
  biggestWin: { username: string; payout: number; multiplier: number } | null;
}

interface CalaoData {
  config: CalaoConfig;
  premiumEnabled: boolean;
  live: { phase: CalaoPhase; bets: number; staked: number };
  stats: { day: Stats; week: Stats; all: Stats };
  rounds: CalaoPastRound[];
}

const PHASE: Record<CalaoPhase, string> = { betting: 'Mises ouvertes', flying: 'En vol', crashed: 'Envolé' };

type Draft = { minBet: string; maxBet: string; maxPayout: string; edgePercent: string };

const draftOf = (c: CalaoConfig): Draft => ({
  minBet: String(c.minBet),
  maxBet: String(c.maxBet),
  maxPayout: String(c.maxPayout),
  edgePercent: String(Math.round(c.houseEdge * 1000) / 10),
});

const returnRate = (s: Stats) => (s.wagered ? `${((s.paid / s.wagered) * 100).toFixed(1)} % redistribués` : 'Aucune mise');

export default function CalaoAdminPage() {
  const { data, error, loading, reload } = useAdminData<CalaoData>('/admin/calao', 5_000);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toggle, setToggle] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (data && !draft) setDraft(draftOf(data.config));
  }, [data, draft]);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox>{error}</ErrorBox>;
  if (!data || !draft) return null;

  const save = async (patch: Partial<CalaoConfig>) => {
    setBusy(true);
    setSaveError(null);
    try {
      const { config } = await adminApi<{ config: CalaoConfig }>('/admin/calao', patch);
      setDraft(draftOf(config));
      setToggle(null);
      await reload();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const { config, live, stats } = data;
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(config));
  const field = (key: keyof Draft, label: string, hint: string, suffix?: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">{label}</span>
      <span className="flex items-center gap-2">
        <input className="field w-40" inputMode="decimal" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(',', '.') })} />
        {suffix && <span className="text-muted">{suffix}</span>}
      </span>
      <span className="text-[12.5px] text-muted">{hint}</span>
    </label>
  );

  return (
    <>
      <PageHeader
        title="Calao"
        subtitle="Jeu à multiplicateur en pièces Premium, contre la plateforme"
        actions={
          <button type="button" className={`btn ${config.enabled ? 'btn-ghost' : 'btn-primary'}`} onClick={() => setToggle(!config.enabled)}>
            {config.enabled ? <Icon.Pause size={18} /> : <Icon.Play size={18} />}
            {config.enabled ? 'Mettre en pause' : 'Activer'}
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {config.enabled && data.premiumEnabled ? <Badge tone="accent">Ouvert aux mises</Badge> : <Badge tone="warn">En pause</Badge>}
        {!data.premiumEnabled && <Badge tone="danger">Mode Premium désactivé dans les réglages des mises</Badge>}
        <Badge tone="info">
          Manche en cours : {PHASE[live.phase]} · {live.bets} mise{live.bets > 1 ? 's' : ''} · <Amount value={live.staked} currency="premium" />
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<Icon.Wallet size={22} />}
          label="Résultat maison · 24 h"
          value={<Amount value={stats.day.house} currency="premium" signedValue />}
          detail={`${stats.day.wagered.toLocaleString('fr-FR')} misés · ${returnRate(stats.day)}`}
          tone={stats.day.house < 0 ? 'danger' : 'accent'}
        />
        <StatCard
          icon={<Icon.Insights size={22} />}
          label="Résultat maison · 7 j"
          value={<Amount value={stats.week.house} currency="premium" signedValue />}
          detail={`${stats.week.wagered.toLocaleString('fr-FR')} misés · ${returnRate(stats.week)}`}
          tone={stats.week.house < 0 ? 'danger' : 'accent'}
        />
        <StatCard
          icon={<Icon.People size={22} />}
          label="Joueurs · 24 h"
          value={stats.day.players}
          detail={`${stats.day.bets} mises sur ${stats.day.rounds} manches`}
          tone="info"
        />
        <StatCard
          icon={<Icon.Trophy size={22} />}
          label="Plus gros gain · 7 j"
          value={stats.week.biggestWin ? <Amount value={stats.week.biggestWin.payout} currency="premium" /> : '—'}
          detail={stats.week.biggestWin ? `${stats.week.biggestWin.username} à ${stats.week.biggestWin.multiplier.toFixed(2)}×` : 'Aucun gain'}
          tone="warn"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[16px] font-medium">Limites et avantage de la maison</h2>
          <p className="mt-1 text-[13px] text-muted">
            Les nouvelles limites valent pour les mises suivantes. L’avantage s’applique à partir de la manche suivante (il est publié avec chaque manche pour la
            vérification).
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {field('minBet', 'Mise minimale', 'Par mise, en pièces Premium.')}
            {field('maxBet', 'Mise maximale', 'Par mise ; un joueur peut placer deux mises par manche.')}
            {field('maxPayout', 'Gain maximal par mise', 'Mise comprise. Une mise qui l’atteint est encaissée automatiquement.')}
            {field(
              'edgePercent',
              'Avantage de la maison',
              `Part des mises gardée en moyenne, entre ${CALAO_EDGE_BOUNDS.min * 100} et ${CALAO_EDGE_BOUNDS.max * 100} %.`,
              '%',
            )}
          </div>
          {saveError && <p className="mt-4 text-[13.5px] text-danger">{saveError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" disabled={!changed || busy} onClick={() => setDraft(draftOf(config))}>
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!changed || busy}
              onClick={() =>
                void save({
                  minBet: Number(draft.minBet),
                  maxBet: Number(draft.maxBet),
                  maxPayout: Number(draft.maxPayout),
                  houseEdge: Number(draft.edgePercent) / 100,
                })
              }
            >
              Enregistrer
            </button>
          </div>
          <p className="mt-4 rounded-xl bg-white/[0.04] p-3 text-[12.5px] text-muted">
            Depuis le lancement : {stats.all.bets.toLocaleString('fr-FR')} mises, <Amount value={stats.all.wagered} currency="premium" /> misés,{' '}
            <Amount value={stats.all.paid} currency="premium" /> payés, résultat <Amount value={stats.all.house} currency="premium" signedValue />.
          </p>
        </section>

        <section className="card p-5">
          <h2 className="text-[16px] font-medium">Dernières manches</h2>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {data.rounds.map((r) => (
              <li key={r.id} title={`Manche ${r.id}`}>
                <Badge tone={r.crash < 2 ? 'muted' : r.crash < 10 ? 'info' : 'warn'}>{r.crash.toFixed(2)}×</Badge>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <Dialog open={toggle !== null} title={toggle ? 'Activer Calao ?' : 'Mettre Calao en pause ?'} onClose={() => setToggle(null)}>
        <p className="text-[14px] text-muted">
          {toggle
            ? 'Les joueurs pourront de nouveau miser dès la prochaine manche.'
            : 'Plus aucune nouvelle mise ne sera acceptée. Les mises déjà en vol vont jusqu’au bout de leur manche.'}
        </p>
        {saveError && <p className="mt-3 text-[13.5px] text-danger">{saveError}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setToggle(null)}>
            Annuler
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save({ enabled: !!toggle })}>
            {toggle ? 'Activer' : 'Mettre en pause'}
          </button>
        </div>
      </Dialog>
    </>
  );
}
