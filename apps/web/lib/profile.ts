'use client';

import { useSyncExternalStore } from 'react';
import {
  buyItem,
  claimLoginBonus,
  completeTutorial,
  gameResult,
  newProfile,
  normalizeProfile,
  recordGame,
  setAppearance,
  utcDay,
  type AppearanceChoice,
  type Color,
  type GameState,
  type OpponentKind,
  type Profile,
  type ProgressSummary,
  type ShopItem,
} from '@ludo/engine';
import { ApiError, api } from './api';
import { forgetAppLock } from './appLock';
import { disablePush } from './push';
import { clearReferrer, storedReferrer } from './referral';
import { deviceId } from './socket';

const GUEST_KEY = 'ludo:profile';
const SESSION_KEY = 'ludo:session';
const ACCOUNT_CACHE_KEY = 'ludo:account-cache';
const ADULT_CACHE_KEY = 'ludo:adult-confirmed';

export interface Session {
  token: string;
  username: string;
}

export interface ProfileState {
  /** False until the saved profile has been read on this device. */
  ready: boolean;
  profile: Profile;
  /** Signed-in account, or null for a guest whose progress stays on this device. */
  session: Session | null;
  rank: number | null;
  /** Purchased coins of the signed-in account, used at Premium tables. */
  premiumCoins: number;
  /** The account certified being 18 or older, which anything Premium requires. */
  adultConfirmed: boolean;
  /** Real name of the signed-in account (only its owner sees it); null if not given yet. */
  fullName: string | null;
}

interface AccountResponse {
  token?: string;
  username: string;
  profile: unknown;
  rank: number;
  premiumCoins?: number;
  adultConfirmed?: boolean;
  fullName?: string | null;
}

const INITIAL: ProfileState = { ready: false, profile: newProfile(), session: null, rank: null, premiumCoins: 0, adultConfirmed: false, fullName: null };
let state = INITIAL;
const listeners = new Set<() => void>();

function set(patch: Partial<ProfileState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** The guest profile, migrating coins and styles saved by earlier versions. */
function loadGuest(): Profile {
  const saved = readJson(GUEST_KEY);
  if (saved) return normalizeProfile(saved);
  const wallet = (readJson('ludo:wallet') ?? {}) as Record<string, unknown>;
  const appearance = readJson('ludo:appearance') ?? undefined;
  return normalizeProfile({ ...newProfile(), coins: wallet.coins, owned: wallet.owned, rewarded: wallet.rewarded, appearance });
}

function saveGuest(profile: Profile) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(profile));
  set({ profile });
}

function applyAccount(res: AccountResponse) {
  const profile = normalizeProfile(res.profile);
  const session = res.token ? { token: res.token, username: res.username } : state.session;
  if (!session) return;
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(profile));
  localStorage.setItem(ADULT_CACHE_KEY, res.adultConfirmed ? '1' : '0');
  set({ session, profile, rank: res.rank, premiumCoins: res.premiumCoins ?? 0, adultConfirmed: res.adultConfirmed ?? false, fullName: res.fullName ?? null, ready: true });
}

function signOutLocally() {
  forgetAppLock();
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ACCOUNT_CACHE_KEY);
  localStorage.removeItem(ADULT_CACHE_KEY);
  set({ session: null, rank: null, premiumCoins: 0, adultConfirmed: false, fullName: null, profile: loadGuest(), ready: true });
}

let initialized = false;

function init() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  const session = readJson(SESSION_KEY) as Session | null;
  if (session?.token) {
    const cached = readJson(ACCOUNT_CACHE_KEY);
    set({
      session,
      profile: cached ? normalizeProfile(cached) : newProfile(),
      adultConfirmed: localStorage.getItem(ADULT_CACHE_KEY) === '1',
      ready: !!cached,
    });
    void refreshProfile();
  } else {
    set({ profile: loadGuest(), ready: true });
  }
}

/** Reloads the account from the server (e.g. after an online game credited it). */
export async function refreshProfile() {
  const token = state.session?.token;
  if (!token) return;
  try {
    applyAccount(await api<AccountResponse>('/me', { token }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) signOutLocally();
    else set({ ready: true });
  }
}

function subscribe(listener: () => void) {
  init();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useProfile(): ProfileState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}

export function getSessionToken(): string | undefined {
  init();
  return state.session?.token;
}

/* ------------------------------------------------------------------ */
/* Account                                                             */
/* ------------------------------------------------------------------ */

export async function register(username: string, password: string, fullName: string) {
  const referrer = storedReferrer();
  const res = await api<AccountResponse>('/register', {
    body: { username, password, fullName, guestProfile: loadGuest(), device: deviceId(), ...(referrer && referrer !== username ? { referrer } : {}) },
  });
  clearReferrer();
  // The guest's progress now lives in the account; start the device's guest profile afresh.
  localStorage.setItem(GUEST_KEY, JSON.stringify({ ...newProfile(), appearance: loadGuest().appearance }));
  applyAccount(res);
}

export async function login(username: string, password: string) {
  applyAccount(await api<AccountResponse>('/login', { body: { username, password } }));
}

/** Adds or corrects the account's real name. */
export async function saveFullName(fullName: string) {
  const token = state.session?.token;
  if (!token) throw new Error('Connecte-toi d’abord.');
  applyAccount(await api<AccountResponse>('/account/name', { token, body: { fullName } }));
}

/** The player certifies being 18 or older; the server records it once for the account. */
export async function confirmAdult() {
  const token = state.session?.token;
  if (!token) throw new Error('Connecte-toi d’abord.');
  applyAccount(await api<AccountResponse>('/account/adult', { token, body: { accept: true } }));
}

export async function logout() {
  const token = state.session?.token;
  await disablePush(token).catch(() => {});
  signOutLocally();
  if (token) await api('/logout', { token, body: {} }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Progress actions: computed locally for guests, by the server for accounts */
/* ------------------------------------------------------------------ */

export async function buy(item: ShopItem) {
  const token = state.session?.token;
  if (token) applyAccount(await api<AccountResponse>('/shop/buy', { token, body: { item } }));
  else saveGuest(buyItem(state.profile, item));
}

export async function chooseAppearance(patch: Partial<AppearanceChoice>) {
  const token = state.session?.token;
  const updated = setAppearance(state.profile, patch);
  if (!token) return saveGuest(updated);
  set({ profile: updated });
  applyAccount(await api<AccountResponse>('/appearance', { token, body: patch }));
}

export interface DailyBonusClaim {
  coins: number;
  streak: number;
  /** Streak freezes spent on missed days by this claim. */
  freezesUsed: number;
  /** A freeze earned by this claim (every 7th day in a row). */
  freezeEarned: boolean;
}

export async function claimDailyBonus(): Promise<DailyBonusClaim> {
  const token = state.session?.token;
  if (token) {
    const res = await api<AccountResponse & DailyBonusClaim>('/daily/login', { token, body: {} });
    applyAccount(res);
    return { coins: res.coins, streak: res.streak, freezesUsed: res.freezesUsed ?? 0, freezeEarned: !!res.freezeEarned };
  }
  const { profile, coins, streak, freezesUsed, freezeEarned } = claimLoginBonus(state.profile, utcDay());
  saveGuest(profile);
  return { coins, streak, freezesUsed, freezeEarned };
}

export async function finishTutorial(): Promise<ProgressSummary | null> {
  const token = state.session?.token;
  if (token) {
    const res = await api<AccountResponse & { summary: ProgressSummary | null }>('/tutorial/complete', { token, body: {} });
    applyAccount(res);
    return res.summary;
  }
  const done = completeTutorial(state.profile);
  if (done) saveGuest(done.profile);
  return done?.summary ?? null;
}

/**
 * Counts a finished game for this device's player. Online games of signed-in players are
 * credited by the server instead, so this is only for local games and guests.
 */
export async function recordFinishedGame(input: {
  state: GameState;
  color: Color;
  opponents: Partial<Record<Color, OpponentKind>>;
  online: boolean;
}): Promise<ProgressSummary | null> {
  const opponentKind = (c: Color): OpponentKind => input.opponents[c] ?? { kind: 'human', online: input.online };
  const token = state.session?.token;
  if (token) {
    try {
      const res = await api<AccountResponse & { summary: ProgressSummary | null }>('/games/local', {
        token,
        body: {
          players: input.state.players,
          rules: input.state.rules,
          history: input.state.history,
          color: input.color,
          opponents: input.opponents,
        },
      });
      applyAccount(res);
      return res.summary;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 429 || err.status === 409)) return null;
      throw err;
    }
  }
  const result = gameResult(input.state, input.color, opponentKind, input.online);
  const recorded = result && recordGame(state.profile, result, utcDay());
  if (!recorded) return null;
  saveGuest(recorded.profile);
  return recorded.summary;
}
