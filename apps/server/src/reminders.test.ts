/**
 * Phone reminders: the day's challenges, and friends coming online.
 * Run with: npm test -w @ludo/server
 */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { dailyChallenges, normalizeProfile, utcDay } from '@ludo/engine';
import { createFriendship, createUser, savePushSubscription, setReminderPrefs, touchLastSeen } from './db';
import type { PushPayload } from './push';
import {
  AWAY_BEFORE_ONLINE_MS,
  FRIEND_ONLINE_PER_DAY,
  SAME_FRIEND_COOLDOWN_MS,
  dailyReminder,
  playerCameOnline,
  runDailyReminders,
  setReminderTransport,
} from './reminders';

let count = 0;
let sent: { userId: number; payload: PushPayload }[] = [];
let online = new Set<number>();

beforeEach(() => {
  sent = [];
  online = new Set();
  setReminderTransport(
    (id) => online.has(id),
    async (userId, payload) => {
      sent.push({ userId, payload });
    },
  );
});

/** A player with a phone subscribed to notifications. */
function player() {
  const user = createUser(`rappel${++count}`, 'x', normalizeProfile({}));
  savePushSubscription(user.id, { endpoint: `https://push.example/${user.id}`, p256dh: 'k', auth: 'a' });
  return user;
}

/** Midday UTC, a day apart for each test so the in-memory limits don't carry over. */
let dayIndex = 0;
const noon = () => Date.UTC(2026, 0, 1 + ++dayIndex, 12);

test('un ami hors de l’app est prévenu quand son ami se connecte', () => {
  const a = player();
  const b = player();
  createFriendship(a.id, b.id);
  playerCameOnline(a.id, a.username, noon());
  assert.equal(sent.length, 1);
  assert.equal(sent[0].userId, b.id);
  assert.match(sent[0].payload.title, new RegExp(`${a.username} est en ligne`));
  assert.equal(sent[0].payload.url, `/?chat=${a.username}`);
});

test('pas de notification à un ami qui a déjà l’app ouverte, ni à un non-ami', () => {
  const a = player();
  const b = player();
  player();
  createFriendship(a.id, b.id);
  online.add(b.id);
  playerCameOnline(a.id, a.username, noon());
  assert.equal(sent.length, 0);
});

test('une simple reconnexion ne prévient personne', () => {
  const a = player();
  const b = player();
  createFriendship(a.id, b.id);
  const now = noon();
  touchLastSeen(a.id, now - AWAY_BEFORE_ONLINE_MS + 60_000);
  playerCameOnline(a.id, a.username, now);
  assert.equal(sent.length, 0);
});

test('le même ami n’est annoncé qu’une fois par période', () => {
  const a = player();
  const b = player();
  createFriendship(a.id, b.id);
  const now = noon();
  playerCameOnline(a.id, a.username, now);
  playerCameOnline(a.id, a.username, now + AWAY_BEFORE_ONLINE_MS + 60_000);
  assert.equal(sent.length, 1);
  playerCameOnline(a.id, a.username, now + SAME_FRIEND_COOLDOWN_MS + 60_000);
  assert.equal(sent.length, 2);
});

test('un joueur reçoit au plus quelques « ami en ligne » par jour', () => {
  const b = player();
  const now = noon();
  for (let i = 0; i < FRIEND_ONLINE_PER_DAY + 2; i++) {
    const friend = player();
    createFriendship(friend.id, b.id);
    playerCameOnline(friend.id, friend.username, now + i * 60_000);
  }
  assert.equal(sent.filter((s) => s.userId === b.id).length, FRIEND_ONLINE_PER_DAY);
});

test('rien la nuit, ni à qui a coupé ces notifications', () => {
  const a = player();
  const b = player();
  const c = player();
  createFriendship(a.id, b.id);
  createFriendship(a.id, c.id);
  setReminderPrefs(c.id, { friends: false });
  playerCameOnline(a.id, a.username, Date.UTC(2026, 5, 1, 23));
  assert.equal(sent.length, 0);
  playerCameOnline(a.id, a.username, Date.UTC(2026, 5, 2, 12));
  assert.deepEqual(
    sent.map((s) => s.userId),
    [b.id],
  );
});

test('le rappel du jour liste les défis restants, et se tait quand tout est fait', () => {
  const day = '2026-03-10';
  const challenges = dailyChallenges(day);
  const fresh = normalizeProfile({});
  const reminder = dailyReminder(fresh, day)!;
  assert.match(reminder.body, new RegExp(challenges[0].label));
  const total = challenges.reduce((s, c) => s + c.coins, 0);
  assert.match(reminder.body, new RegExp(`${total} pièces`));

  const done = normalizeProfile({ daily: { day, progress: {}, done: challenges.map((c) => c.id) }, login: { lastDay: day, streak: 1 } });
  assert.equal(dailyReminder(done, day), null);
});

test('le rappel met en avant la série de connexion en jeu', () => {
  const day = '2026-03-10';
  const profile = normalizeProfile({ login: { lastDay: '2026-03-09', streak: 4 } });
  assert.match(dailyReminder(profile, day)!.title, /série de 4 jours/);
});

test('le rappel du jour part une seule fois, à l’heure prévue, aux joueurs actifs', async () => {
  const at = Date.UTC(2027, 1, 3, 19);
  const active = player();
  const inactive = player();
  const busy = player();
  touchLastSeen(active.id, at - 2 * 24 * 3_600_000);
  touchLastSeen(inactive.id, at - 40 * 24 * 3_600_000);
  touchLastSeen(busy.id, at - 3_600_000);
  online.add(busy.id);

  assert.equal(await runDailyReminders(Date.UTC(2027, 1, 3, 10)), 0, 'trop tôt');
  await runDailyReminders(at);
  assert.deepEqual(
    sent.map((s) => s.userId),
    [active.id],
  );
  assert.equal(await runDailyReminders(at + 60_000), 0, 'déjà envoyé aujourd’hui');
  assert.equal(utcDay(new Date(at)), '2027-02-03');
});

test('chaque appareil reçoit la notification dans la langue de son app', async () => {
  const { inLang } = await import('./push');
  const payload = { title: 'Bonjour', body: 'Texte', titleEn: 'Hello', bodyEn: 'Text', url: '/', tag: 't' };
  assert.deepEqual(inLang(payload, 'en'), { title: 'Hello', body: 'Text', url: '/', tag: 't' });
  assert.deepEqual(inLang(payload, 'fr'), { title: 'Bonjour', body: 'Texte', url: '/', tag: 't' });
  // Sans version anglaise (annonce écrite en français) : le français.
  assert.equal(inLang({ title: 'Annonce', body: 'x', url: '/', tag: 't' }, 'en').title, 'Annonce');
});

test('les rappels existent en anglais', () => {
  const day = '2026-03-10';
  const reminder = dailyReminder(normalizeProfile({ login: { lastDay: '2026-03-09', streak: 4 } }), day)!;
  assert.match(reminder.titleEn!, /4-day streak/);
  assert.match(reminder.bodyEn!, new RegExp(dailyChallenges(day)[0].labelEn));
  const a = player();
  const b = player();
  createFriendship(a.id, b.id);
  playerCameOnline(a.id, a.username, noon());
  assert.equal(sent[0].payload.titleEn, `🟢 ${a.username} is online`);
});
