'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  calaoRoundMessage,
  crashPointFromDigest,
  type CalaoBetRequest,
  type CalaoBetView,
  type CalaoPastRound,
  type CalaoRoundView,
  type WalletChange,
} from '@ludo/engine';
import { getSocket } from './socket';
import { getSessionToken } from './profile';

export interface CalaoState {
  round: CalaoRoundView | null;
  /** Server clock minus this device's clock, to line the flight up with the server. */
  offset: number;
  /** Username of the signed-in player, null for a guest who can only watch. */
  me: string | null;
  /** Premium balance as the server last reported it after a Calao move. */
  balance: number | null;
  connected: boolean;
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Joins the Calao rounds over the socket while the page is open. */
export function useCalao(token: string | undefined) {
  const [state, setState] = useState<CalaoState>({ round: null, offset: 0, me: null, balance: null, connected: false });
  const roundId = useRef<string | null>(null);

  useEffect(() => {
    const socket = getSocket();
    const sync = (round: CalaoRoundView) => {
      roundId.current = round.id;
      return { round, offset: round.serverNow - Date.now() };
    };
    const join = () => {
      socket.emit('calao:join', { auth: getSessionToken() }, (res) => {
        if (res.ok) setState((s) => ({ ...s, ...sync(res.round), me: res.me, connected: true }));
      });
    };
    const onRound = (round: CalaoRoundView) => setState((s) => ({ ...s, ...sync(round) }));
    const onBets = ({ roundId: id, bets }: { roundId: string; bets: CalaoBetView[] }) => {
      if (id !== roundId.current) return;
      setState((s) => (s.round ? { ...s, round: { ...s.round, bets } } : s));
    };
    const onWallet = (change: WalletChange) => setState((s) => ({ ...s, balance: change.balance.premium }));
    const onDisconnect = () => setState((s) => ({ ...s, connected: false }));
    socket.on('connect', join);
    socket.on('disconnect', onDisconnect);
    socket.on('calao:round', onRound);
    socket.on('calao:bets', onBets);
    socket.on('wallet:changed', onWallet);
    if (socket.connected) join();
    else socket.connect();
    return () => {
      socket.off('connect', join);
      socket.off('disconnect', onDisconnect);
      socket.off('calao:round', onRound);
      socket.off('calao:bets', onBets);
      socket.off('wallet:changed', onWallet);
      socket.emit('calao:leave');
    };
    // Joins again when the player signs in or out.
  }, [token]);

  const send = useCallback(
    <T extends object>(event: 'calao:bet' | 'calao:cancel' | 'calao:cashout', payload: CalaoBetRequest | { slot: number }) =>
      new Promise<Result<T>>((resolve) => {
        const socket = getSocket();
        if (!socket.connected) return resolve({ ok: false, error: 'Connexion perdue, nouvelle tentative…' });
        const timer = setTimeout(() => resolve({ ok: false, error: 'Le serveur ne répond pas.' }), 8_000);
        (socket.emit as (e: string, p: unknown, ack: (res: Result<T>) => void) => void)(event, payload, (res) => {
          clearTimeout(timer);
          resolve(res);
        });
      }),
    [],
  );

  return {
    ...state,
    bet: (request: CalaoBetRequest) => send('calao:bet', request),
    cancel: (slot: number) => send('calao:cancel', { slot }),
    cashOut: (slot: number) => send<{ multiplier: number; payout: number }>('calao:cashout', { slot }),
  };
}

/** Server time on this device's clock. */
export const serverClock = (offset: number) => Date.now() + offset;

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Checks a finished round on this phone: that the seed revealed matches the commitment shown
 * before the bets, and recomputes the crash point from it.
 */
export async function verifyCalaoRound(round: CalaoPastRound): Promise<{ commitOk: boolean; crash: number }> {
  // The server hashes, and keys the HMAC with, the seed's hex text.
  const commitOk = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(round.seed))) === round.commit;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(round.seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(calaoRoundMessage(round.id)));
  return { commitOk, crash: crashPointFromDigest(new Uint8Array(digest), round.houseEdge) };
}

/** Colour of a past crash point: low, good, great. */
export function crashTone(crash: number): string {
  if (crash < 2) return 'bg-sky-500/15 text-sky-300';
  if (crash < 10) return 'bg-violet-500/20 text-violet-300';
  return 'bg-amber-400/20 text-amber-300';
}

export const formatMultiplier = (m: number) => `${m.toFixed(2)}×`;
