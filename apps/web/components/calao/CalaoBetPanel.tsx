'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CALAO_MIN_AUTO,
  calaoMultiplierAt,
  calaoPayout,
  type CalaoBetRequest,
  type CalaoBetView,
  type CalaoRoundView,
} from '@ludo/engine';
import { CoinIcon, GemIcon } from '@/components/Coins';
import { formatMultiplier, serverClock } from '@/lib/calao';
import { useLang } from '@/lib/i18n';
import { sfx } from '@/lib/sound';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

interface Props {
  slot: number;
  round: CalaoRoundView;
  offset: number;
  /** This panel's bet in the current round, if any. */
  mine: CalaoBetView | undefined;
  /** Whether new bets are taken (the admins can pause real bets; demo bets always are). */
  open: boolean;
  /** Demo coins instead of Premium ones. */
  demo?: boolean;
  bet: (request: CalaoBetRequest) => Promise<Result>;
  cancel: (slot: number) => Promise<Result>;
  cashOut: (slot: number) => Promise<Result<{ multiplier: number; payout: number }>>;
  /** Runs a Premium action once the player certified being 18 or older. */
  gate: (action: () => void) => void;
  onError: (message: string) => void;
}

const storageKey = (slot: number) => `luchat:calao:${slot}`;

interface Saved {
  stake: number;
  autoOn: boolean;
  auto: number;
}

function loadSaved(slot: number, minBet: number): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(slot)) ?? 'null') as Partial<Saved> | null;
    if (raw && typeof raw.stake === 'number') return { stake: raw.stake, autoOn: !!raw.autoOn, auto: Number(raw.auto) || 2 };
  } catch {
    /* nothing saved */
  }
  return { stake: Math.max(minBet, slot === 0 ? 500 : 200), autoOn: slot === 1, auto: 2 };
}

/** The multiplier of the flight in progress, refreshed ten times a second. */
function useLiveMultiplier(round: CalaoRoundView, offset: number): number {
  const [m, setM] = useState(1);
  useEffect(() => {
    if (round.phase !== 'flying') return;
    const update = () => setM(calaoMultiplierAt(serverClock(offset) - round.takeOffAt));
    update();
    const timer = setInterval(update, 100);
    return () => clearInterval(timer);
  }, [round.phase, round.takeOffAt, offset]);
  return round.phase === 'flying' ? m : 1;
}

/** One of the two bets a player can hold in a round: stake, automatic cash-out and the big button. */
export function CalaoBetPanel({ slot, round, offset, mine, open, demo = false, bet, cancel, cashOut, gate, onError }: Props) {
  const { t } = useLang();
  const { minBet, maxBet, maxPayout } = round.limits;
  const [saved, setSaved] = useState<Saved>(() => ({ stake: Math.max(minBet, 500), autoOn: false, auto: 2 }));
  const [stakeText, setStakeText] = useState(String(saved.stake));
  const [autoText, setAutoText] = useState(saved.auto.toFixed(2));
  /** Bet asked for during a flight, placed as soon as the next round takes bets. */
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useLiveMultiplier(round, offset);

  useEffect(() => {
    const s = loadSaved(slot, minBet);
    setSaved(s);
    setStakeText(String(s.stake));
    setAutoText(s.auto.toFixed(2));
  }, [slot, minBet]);

  const save = (patch: Partial<Saved>) => {
    const next = { ...saved, ...patch };
    setSaved(next);
    localStorage.setItem(storageKey(slot), JSON.stringify(next));
  };

  const clampStake = (n: number) => Math.min(maxBet, Math.max(minBet, Math.round(n)));
  const setStake = (n: number) => {
    const v = clampStake(n);
    save({ stake: v });
    setStakeText(String(v));
  };
  const request = (): CalaoBetRequest | null => {
    const stake = Number(stakeText);
    if (!Number.isInteger(stake) || stake < minBet || stake > maxBet) {
      onError(
        t(
          `Mise entre ${minBet.toLocaleString('fr-FR')} et ${maxBet.toLocaleString('fr-FR')} pièces Premium.`,
          `Stake between ${minBet.toLocaleString('en-US')} and ${maxBet.toLocaleString('en-US')} Premium coins.`,
        ),
      );
      return null;
    }
    const auto = Number(autoText);
    if (saved.autoOn && (!Number.isFinite(auto) || auto < CALAO_MIN_AUTO)) {
      onError(t(`Encaissement automatique à partir de ${CALAO_MIN_AUTO}×.`, `Auto cash-out from ${CALAO_MIN_AUTO}×.`));
      return null;
    }
    return { slot, stake, auto: saved.autoOn ? auto : null };
  };

  const run = async (action: () => Promise<Result<object>>, after?: (res: Result<object>) => void) => {
    setBusy(true);
    const res = await action();
    setBusy(false);
    if (!res.ok) onError(res.error);
    after?.(res);
  };

  // A bet asked for during the previous flight goes in as soon as bets open.
  const placedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!queued || round.phase !== 'betting' || !open || placedFor.current === round.id) return;
    placedFor.current = round.id;
    setQueued(false);
    const req = request();
    if (req) void run(() => bet(req));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, round.phase, round.id, open]);

  // Sound when this bet is cashed out, by hand or automatically.
  const cashedRef = useRef<string | null>(null);
  useEffect(() => {
    if (mine?.cashedAt && cashedRef.current !== mine.id) {
      cashedRef.current = mine.id;
      sfx.calaoCashOut();
    }
  }, [mine?.cashedAt, mine?.id]);

  const locked = !!mine || queued;
  // While a bet is in play, the panel shows that bet, not what is typed for the next one.
  const shownStake = mine ? String(mine.stake) : stakeText;
  const shownAutoOn = mine ? mine.auto !== null : saved.autoOn;
  const shownAuto = mine?.auto != null ? mine.auto.toFixed(2) : autoText;
  const lost = round.phase === 'crashed' && mine && mine.cashedAt === null;

  let button: { label: string; sub?: string; className: string; onClick?: () => void; disabled?: boolean };
  if (mine && mine.cashedAt !== null) {
    button = {
      label: t('Encaissé', 'Cashed out'),
      sub: `${formatMultiplier(mine.cashedAt)} · +${(mine.payout ?? 0).toLocaleString('fr-FR')}`,
      className: 'bg-emerald-600/30 text-emerald-200',
      disabled: true,
    };
  } else if (lost) {
    button = { label: t('Envolé…', 'Flew away…'), sub: `−${mine.stake.toLocaleString('fr-FR')}`, className: 'bg-rose-600/25 text-rose-200', disabled: true };
  } else if (mine && round.phase === 'flying') {
    const payout = calaoPayout(mine.stake, live, maxPayout);
    button = {
      label: t('Encaisser', 'Cash out'),
      sub: payout.toLocaleString('fr-FR'),
      className: 'bg-gradient-to-b from-amber-300 to-orange-500 text-[#2b1400] shadow-lg shadow-orange-500/30',
      onClick: () => void run(() => cashOut(slot)),
    };
  } else if (mine) {
    button = {
      label: t('Annuler', 'Cancel'),
      sub: t('Mise placée', 'Bet placed'),
      className: 'bg-rose-500 text-white',
      onClick: () => void run(() => cancel(slot)),
    };
  } else if (queued) {
    button = {
      label: t('Annuler', 'Cancel'),
      sub: t('En attente du prochain vol', 'Waiting for the next flight'),
      className: 'bg-rose-500/80 text-white',
      onClick: () => setQueued(false),
    };
  } else if (!open) {
    button = { label: t('En pause', 'Paused'), className: 'bg-[#2a3942] text-[#8696a0]', disabled: true };
  } else if (round.phase === 'betting') {
    button = {
      label: t('Miser', 'Bet'),
      sub: Number(stakeText).toLocaleString('fr-FR'),
      className: 'bg-[#00a884] text-[#0b141a] shadow-lg shadow-emerald-500/20',
      onClick: () =>
        gate(() => {
          const req = request();
          if (req) void run(() => bet(req));
        }),
    };
  } else {
    button = {
      label: t('Miser', 'Bet'),
      sub: t('au prochain vol', 'on the next flight'),
      className: 'bg-[#00a884]/85 text-[#0b141a]',
      onClick: () => gate(() => request() && setQueued(true)),
    };
  }

  const chips = [minBet, 500, 1_000, 5_000].filter((v, i, all) => v >= minBet && v <= maxBet && all.indexOf(v) === i);

  return (
    <section className="rounded-3xl bg-[#1f2c33] p-3">
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex h-11 items-center rounded-full bg-[#0b141a]">
            <button
              type="button"
              disabled={locked}
              onClick={() => setStake(Math.floor(Number(stakeText) / 2) || minBet)}
              className="grid size-11 shrink-0 place-items-center text-xl text-[#aebac1] disabled:opacity-40"
              aria-label={t('Diviser la mise par deux', 'Halve the stake')}
            >
              −
            </button>
            <label className="flex min-w-0 flex-1 items-center justify-center gap-1">
              {demo ? <CoinIcon size={16} /> : <GemIcon size={16} />}
              <input
                inputMode="numeric"
                disabled={locked}
                value={shownStake}
                onChange={(e) => setStakeText(e.target.value.replace(/\D/g, '').slice(0, 9))}
                onBlur={() => setStake(Number(stakeText) || minBet)}
                className="w-full min-w-0 bg-transparent text-center text-[17px] font-bold tabular-nums outline-none disabled:opacity-60"
                aria-label={t('Mise', 'Stake')}
              />
            </label>
            <button
              type="button"
              disabled={locked}
              onClick={() => setStake(Number(stakeText) * 2 || minBet)}
              className="grid size-11 shrink-0 place-items-center text-xl text-[#aebac1] disabled:opacity-40"
              aria-label={t('Doubler la mise', 'Double the stake')}
            >
              +
            </button>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {chips.map((v) => (
              <button
                key={v}
                type="button"
                disabled={locked}
                onClick={() => setStake(v)}
                className="h-7 rounded-full bg-[#2a3942] text-[12.5px] font-semibold tabular-nums text-[#d1d7db] disabled:opacity-40"
              >
                {v >= 1000 ? `${v / 1000}k` : v}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          disabled={button.disabled || busy}
          onClick={button.onClick}
          className={`flex w-[42%] shrink-0 flex-col items-center justify-center rounded-2xl px-2 transition active:scale-[0.97] disabled:active:scale-100 ${button.className} ${busy ? 'opacity-70' : ''}`}
        >
          <span className="text-[18px] leading-tight font-bold">{button.label}</span>
          {button.sub && <span className="mt-0.5 text-[13px] font-semibold tabular-nums opacity-85">{button.sub}</span>}
        </button>
      </div>
      <div className="mt-2.5 flex items-center gap-2 px-1">
        <button
          type="button"
          role="switch"
          aria-checked={shownAutoOn}
          disabled={locked}
          onClick={() => save({ autoOn: !saved.autoOn })}
          className={`relative h-6 w-10 shrink-0 rounded-full transition disabled:opacity-50 ${shownAutoOn ? 'bg-[#00a884]' : 'bg-[#2a3942]'}`}
        >
          <span className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${shownAutoOn ? 'left-[18px]' : 'left-0.5'}`} />
          <span className="sr-only">{t('Encaissement automatique', 'Auto cash-out')}</span>
        </button>
        <span className="flex-1 text-[13px] text-[#aebac1]">{t('Encaisser auto. à', 'Auto cash-out at')}</span>
        <label className={`flex h-8 w-24 items-center rounded-full bg-[#0b141a] px-3 ${shownAutoOn ? '' : 'opacity-40'}`}>
          <input
            inputMode="decimal"
            disabled={locked || !saved.autoOn}
            value={shownAuto}
            onChange={(e) => setAutoText(e.target.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 7))}
            onBlur={() => {
              const n = Math.max(CALAO_MIN_AUTO, Number(autoText) || 2);
              setAutoText(n.toFixed(2));
              save({ auto: n });
            }}
            className="w-full min-w-0 bg-transparent text-right text-[14px] font-bold tabular-nums outline-none"
            aria-label={t('Multiplicateur d’encaissement automatique', 'Auto cash-out multiplier')}
          />
          <span className="ml-0.5 text-[14px] font-bold text-[#8696a0]">×</span>
        </label>
      </div>
    </section>
  );
}
