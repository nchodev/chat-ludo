import { dailyChallenges, dailyState, loginBonusAvailable, nextLoginStreak, utcDay, type Profile } from '@ludo/engine';
import * as db from './db';
import { sendPush, type PushPayload } from './push';

/**
 * Two phone notifications that bring players back without flooding them:
 * - once a day, what's left of the day's challenges (and the login streak at stake);
 * - when a friend opens the app after a while away.
 * Neither is sent at night, nor to a player who has the app open (they already see it there).
 */

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Players' clock, in hours from UTC (Dakar and Abidjan: 0). */
const UTC_OFFSET = Number(process.env.PUSH_UTC_OFFSET ?? 0);
/** Local hour at which the daily reminder goes out. */
const DAILY_HOUR = Number(process.env.DAILY_PUSH_HOUR ?? 18);
/** No notification of these kinds between these local hours. */
const QUIET_FROM = 22;
const QUIET_UNTIL = 8;

/** A friend counts as "coming online" only after this long away, so a reconnection says nothing. */
export const AWAY_BEFORE_ONLINE_MS = 30 * 60_000;
/** The same friend is announced to the same player at most once in this window. */
export const SAME_FRIEND_COOLDOWN_MS = 6 * HOUR;
/** "Friend online" notifications a player gets in one day, at most. */
export const FRIEND_ONLINE_PER_DAY = 3;
/** Players who haven't opened the app for this long no longer get the daily reminder. */
export const DAILY_AUDIENCE_DAYS = 14;

function localHour(now: number): number {
  return (((new Date(now).getUTCHours() + UTC_OFFSET) % 24) + 24) % 24;
}

export function isQuietHour(now = Date.now()): boolean {
  const h = localHour(now);
  return QUIET_FROM > QUIET_UNTIL ? h >= QUIET_FROM || h < QUIET_UNTIL : h >= QUIET_FROM && h < QUIET_UNTIL;
}

type Send = (userId: number, payload: PushPayload) => Promise<void>;
let send: Send = sendPush;
let isOnline: (userId: number) => boolean = () => false;

/** Set by the socket server; tests replace `push` to see what would be sent. */
export function setReminderTransport(online: (userId: number) => boolean, push: Send = sendPush) {
  isOnline = online;
  send = push;
}

/* ------------------------------------------------------------------ */
/* Friend online                                                       */
/* ------------------------------------------------------------------ */

/** recipient → friend → last time that friend was announced to them. */
const lastAnnounced = new Map<number, Map<number, number>>();
/** recipient → [day, count] of "friend online" notifications received that day. */
const sentToday = new Map<number, [string, number]>();

/**
 * Called when a player's first app opens. Tells their friends (those who want it, whose app is closed)
 * that they're online, unless they only just left or it's night.
 */
export function playerCameOnline(userId: number, username: string, now = Date.now()) {
  const seen = db.lastSeenAt(userId);
  db.touchLastSeen(userId, now);
  if (seen !== null && now - seen < AWAY_BEFORE_ONLINE_MS) return;
  if (isQuietHour(now)) return;
  const day = utcDay(new Date(now));
  for (const friendId of db.friendsToTellOnline(userId)) {
    if (isOnline(friendId)) continue;
    const perFriend = lastAnnounced.get(friendId) ?? new Map<number, number>();
    const last = perFriend.get(userId);
    if (last !== undefined && now - last < SAME_FRIEND_COOLDOWN_MS) continue;
    const [countDay, count] = sentToday.get(friendId) ?? [day, 0];
    const todayCount = countDay === day ? count : 0;
    if (todayCount >= FRIEND_ONLINE_PER_DAY) continue;
    perFriend.set(userId, now);
    lastAnnounced.set(friendId, perFriend);
    sentToday.set(friendId, [day, todayCount + 1]);
    void send(friendId, {
      title: `🟢 ${username} est en ligne`,
      body: 'Ton ami vient d’ouvrir l’app. Envoie-lui un message ou lance une partie !',
      titleEn: `🟢 ${username} is online`,
      bodyEn: 'Your friend just opened the app. Send them a message or start a game!',
      url: `/?chat=${encodeURIComponent(username)}`,
      tag: 'friend-online',
    }).catch(() => {});
  }
}

/** Called when a player's last app closes. */
export function playerWentOffline(userId: number, now = Date.now()) {
  db.touchLastSeen(userId, now);
}

/* ------------------------------------------------------------------ */
/* Daily challenges                                                    */
/* ------------------------------------------------------------------ */

/** What the daily reminder says to this player today, or null when they have nothing left to do. */
export function dailyReminder(profile: Profile, day: string): PushPayload | null {
  const daily = dailyState(profile, day);
  const left = dailyChallenges(day).filter((c) => !daily.done.includes(c.id));
  const bonus = loginBonusAvailable(profile, day);
  if (left.length === 0 && !bonus) return null;

  const streak = bonus ? nextLoginStreak(profile, day) - 1 : profile.login.streak;
  const coins = left.reduce((sum, c) => sum + c.coins, 0);
  const all = left.length === dailyChallenges(day).length;
  const plural = left.length > 1 ? 's' : '';
  const title =
    bonus && streak >= 2
      ? `🔥 Ta série de ${streak} jours t’attend`
      : all
        ? '🎯 Les défis du jour sont là'
        : `🎯 Encore ${left.length} défi${plural} aujourd’hui`;
  const titleEn =
    bonus && streak >= 2
      ? `🔥 Your ${streak}-day streak is waiting`
      : all
        ? '🎯 Today’s challenges are here'
        : `🎯 ${left.length} challenge${plural} left today`;
  const body =
    left.length > 0
      ? `${left.map((c) => c.label).join(' · ')} — ${coins} pièces à gagner.`
      : 'Récupère ton bonus du jour avant minuit.';
  const bodyEn =
    left.length > 0
      ? `${left.map((c) => c.labelEn).join(' · ')} — ${coins} coins to win.`
      : 'Claim your daily bonus before midnight.';
  return { title, body, titleEn, bodyEn, url: '/', tag: 'daily-challenges' };
}

const SENT_KEY = 'daily_reminder_day';

/**
 * Sends the day's reminder once the local hour is reached, once a day (the day is saved before sending,
 * so a restart never sends it twice). One player after the other, to keep connections few.
 */
export async function runDailyReminders(now = Date.now()): Promise<number> {
  const day = utcDay(new Date(now));
  if (localHour(now) < DAILY_HOUR || isQuietHour(now)) return 0;
  if (db.getSetting<string>(SENT_KEY) === day) return 0;
  db.saveSetting(SENT_KEY, day);
  let sent = 0;
  for (const { id, profile } of db.dailyReminderAudience(now - DAILY_AUDIENCE_DAYS * DAY)) {
    if (isOnline(id)) continue;
    const payload = dailyReminder(profile, day);
    if (!payload) continue;
    await send(id, payload).catch(() => {});
    sent++;
  }
  return sent;
}

export function startDailyReminders() {
  const tick = () =>
    void runDailyReminders()
      .then((n) => n && console.log(`Rappel des défis du jour envoyé à ${n} joueur(s)`))
      .catch((err) => console.error('Rappel des défis du jour impossible', err));
  tick();
  return setInterval(tick, 60_000);
}
