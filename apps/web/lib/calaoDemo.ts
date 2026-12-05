'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CALAO_MIN_AUTO,
  calaoCapMultiplier,
  calaoMultiplierAt,
  calaoPayout,
  isCalaoSlot,
  parseCalaoAuto,
  type CalaoBetRequest,
  type CalaoBetView,
  type CalaoRoundView,
} from '@ludo/engine';
import { serverClock } from './calao';
import { tr } from './i18n';

/** Demo coins given to try Calao, and given again on demand once spent. */
export const CALAO_DEMO_COINS = 10_000;

const KEY = 'luchat:calao:demo';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

interface DemoBet extends CalaoBetView {
  roundId: string;
  target: number;
}

function loadBalance(): number {
  const n = Number(localStorage.getItem(KEY));
  return Number.isFinite(n) && localStorage.getItem(KEY) !== null ? Math.max(0, Math.floor(n)) : CALAO_DEMO_COINS;
}

/**
 * Calao with demo coins, played on this phone against the live flights everyone watches: same
 * rounds, same crash points, same limits, but the coins are only kept on this device, worth
 * nothing and never sent to the server. Nothing to win or lose, so nothing to cheat either.
 */
export function useCalaoDemo(round: CalaoRoundView | null, offset: number) {
  const [balance, setBalanceState] = useState(CALAO_DEMO_COINS);
  const [bets, setBets] = useState<DemoBet[]>([]);
  const betsRef = useRef(bets);
  betsRef.current = bets;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  useEffect(() => setBalanceState(loadBalance()), []);

  const setBalance = useCallback((next: number) => {
    balanceRef.current = next;
    setBalanceState(next);
    localStorage.setItem(KEY, String(next));
  }, []);

  const settle = useCallback(
    (id: string, multiplier: number) => {
      const bet = betsRef.current.find((b) => b.id === id);
      if (!bet || bet.cashedAt !== null || !round) return null;
      const payout = calaoPayout(bet.stake, multiplier, round.limits.maxPayout);
      setBalance(balanceRef.current + payout);
      const next = betsRef.current.map((b) => (b.id === id ? { ...b, cashedAt: multiplier, payout } : b));
      betsRef.current = next;
      setBets(next);
      return payout;
    },
    [round, setBalance],
  );

  // Automatic cash-outs during the flight, and those reached right up to the crash point.
  useEffect(() => {
    if (!round || (round.phase !== 'flying' && round.phase !== 'crashed')) return;
    const check = () => {
      const reached = round.phase === 'crashed' ? (round.crash ?? 1) : calaoMultiplierAt(serverClock(offset) - round.takeOffAt);
      for (const bet of betsRef.current) {
        if (bet.roundId === round.id && bet.cashedAt === null && bet.target <= reached) settle(bet.id, bet.target);
      }
    };
    check();
    if (round.phase !== 'flying') return;
    const timer = setInterval(check, 50);
    return () => clearInterval(timer);
  }, [round, offset, settle]);

  // Bets of earlier rounds are cleared once a new round takes bets.
  useEffect(() => {
    if (round?.phase === 'betting') setBets((all) => all.filter((b) => b.roundId === round.id));
  }, [round?.id, round?.phase]);

  const bet = useCallback(
    async ({ slot, stake, auto }: CalaoBetRequest): Promise<Result> => {
      if (!round) return { ok: false, error: tr('Connexion au ciel…', 'Reaching the sky…') };
      if (round.phase !== 'betting' || serverClock(offset) >= round.takeOffAt) {
        return { ok: false, error: tr('Le calao s’est déjà envolé : attends la prochaine manche.', 'The hornbill has already taken off: wait for the next round.') };
      }
      if (!isCalaoSlot(slot) || betsRef.current.some((b) => b.roundId === round.id && b.slot === slot)) {
        return { ok: false, error: tr('Tu as déjà misé ici pour cette manche.', 'You already bet here this round.') };
      }
      const { minBet, maxBet, maxPayout } = round.limits;
      if (!Number.isInteger(stake) || stake < minBet || stake > maxBet) {
        return { ok: false, error: tr(`La mise doit être entre ${minBet} et ${maxBet} pièces.`, `The stake must be between ${minBet} and ${maxBet} coins.`) };
      }
      const parsed = parseCalaoAuto(auto);
      if (parsed === undefined) return { ok: false, error: tr(`Encaissement automatique à partir de ${CALAO_MIN_AUTO}×.`, `Auto cash-out from ${CALAO_MIN_AUTO}×.`) };
      if (balanceRef.current < stake) return { ok: false, error: tr('Solde démo insuffisant : recharge-le.', 'Not enough demo coins: top them up.') };
      setBalance(balanceRef.current - stake);
      const next: DemoBet = {
        id: `demo-${round.id}-${slot}`,
        roundId: round.id,
        player: tr('Toi (démo)', 'You (demo)'),
        slot,
        stake,
        auto: parsed,
        target: Math.min(parsed ?? Infinity, calaoCapMultiplier(stake, maxPayout)),
        cashedAt: null,
        payout: null,
      };
      betsRef.current = [...betsRef.current, next];
      setBets(betsRef.current);
      return { ok: true };
    },
    [round, offset, setBalance],
  );

  const cancel = useCallback(
    async (slot: number): Promise<Result> => {
      const found = round && betsRef.current.find((b) => b.roundId === round.id && b.slot === slot);
      if (!found || round.phase !== 'betting') return { ok: false, error: tr('Trop tard : le calao a décollé.', 'Too late: the hornbill took off.') };
      setBalance(balanceRef.current + found.stake);
      betsRef.current = betsRef.current.filter((b) => b !== found);
      setBets(betsRef.current);
      return { ok: true };
    },
    [round, setBalance],
  );

  const cashOut = useCallback(
    async (slot: number): Promise<Result<{ multiplier: number; payout: number }>> => {
      const found = round && betsRef.current.find((b) => b.roundId === round.id && b.slot === slot);
      if (!found || found.cashedAt !== null) return { ok: false, error: tr('Aucune mise en cours.', 'No bet in play.') };
      if (round.phase !== 'flying') return { ok: false, error: tr('Trop tard : le calao s’est envolé.', 'Too late: the hornbill flew away.') };
      const multiplier = Math.min(calaoMultiplierAt(serverClock(offset) - round.takeOffAt), found.target);
      const payout = settle(found.id, multiplier);
      return payout === null ? { ok: false, error: tr('Aucune mise en cours.', 'No bet in play.') } : { ok: true, multiplier, payout };
    },
    [round, offset, settle],
  );

  /** Gives the demo coins back, e.g. once they are spent. */
  const refill = useCallback(() => setBalance(CALAO_DEMO_COINS), [setBalance]);

  const current = round ? bets.filter((b) => b.roundId === round.id) : [];
  return { balance, bets: current, bet, cancel, cashOut, refill };
}
