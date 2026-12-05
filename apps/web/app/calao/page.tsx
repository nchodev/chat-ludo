'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { CalaoPastRound } from '@ludo/engine';
import { BackButton } from '@/components/BackButton';
import { CoinBadge, CoinIcon, GemIcon } from '@/components/Coins';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { useAdultGate } from '@/components/AdultNotice';
import { CalaoLogo, CalaoWordmark } from '@/components/calao/CalaoBird';
import { CalaoBetPanel } from '@/components/calao/CalaoBetPanel';
import { CalaoSky } from '@/components/calao/CalaoSky';
import { crashTone, formatMultiplier, useCalao, verifyCalaoRound } from '@/lib/calao';
import { CALAO_DEMO_COINS, useCalaoDemo } from '@/lib/calaoDemo';
import { useLang } from '@/lib/i18n';
import { useProfile } from '@/lib/profile';
import { sfx } from '@/lib/sound';

/** Checks a finished round on this phone and shows the result. */
function FairnessSheet({ round, onClose }: { round: CalaoPastRound | null; onClose: () => void }) {
  const { t } = useLang();
  const [check, setCheck] = useState<{ commitOk: boolean; crash: number } | null>(null);
  useEffect(() => {
    setCheck(null);
    if (round) void verifyCalaoRound(round).then(setCheck);
  }, [round]);
  return (
    <Sheet open={!!round} title={t('Vérifier la manche', 'Check the round')} onClose={onClose}>
      {round && (
        <div className="flex flex-col gap-3 px-5 pb-6 text-[14px]">
          <p className="text-[#aebac1]">
            {t(
              'Avant chaque manche, le serveur publie l’empreinte SHA-256 d’une graine secrète. Le point d’envol se calcule à partir de cette graine : une fois la manche finie, la graine est révélée et ton téléphone refait le calcul.',
              'Before each round the server publishes the SHA-256 fingerprint of a secret seed. The fly-away point is computed from that seed: once the round is over, the seed is revealed and your phone redoes the computation.',
            )}
          </p>
          <dl className="flex flex-col gap-2 rounded-2xl bg-[#0b141a] p-3 font-mono text-[11.5px] break-all text-[#d1d7db]">
            <div>
              <dt className="font-sans text-[12px] text-[#8696a0]">{t('Manche', 'Round')}</dt>
              <dd>{round.id}</dd>
            </div>
            <div>
              <dt className="font-sans text-[12px] text-[#8696a0]">{t('Empreinte publiée', 'Published fingerprint')}</dt>
              <dd>{round.commit}</dd>
            </div>
            <div>
              <dt className="font-sans text-[12px] text-[#8696a0]">{t('Graine révélée', 'Revealed seed')}</dt>
              <dd>{round.seed}</dd>
            </div>
          </dl>
          {check ? (
            <div className={`flex items-start gap-2 rounded-2xl p-3 ${check.commitOk && check.crash === round.crash ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>
              {check.commitOk && check.crash === round.crash ? <Icon.Check size={20} /> : <Icon.Block size={20} />}
              <span>
                {check.commitOk && check.crash === round.crash
                  ? t(
                      `Vérifié : la graine correspond à l’empreinte et donne bien ${formatMultiplier(check.crash)}.`,
                      `Verified: the seed matches the fingerprint and gives ${formatMultiplier(check.crash)}.`,
                    )
                  : t(
                      `Anomalie : la graine donne ${formatMultiplier(check.crash)} (empreinte ${check.commitOk ? 'correcte' : 'différente'}).`,
                      `Mismatch: the seed gives ${formatMultiplier(check.crash)} (fingerprint ${check.commitOk ? 'matches' : 'differs'}).`,
                    )}
              </span>
            </div>
          ) : (
            <p className="text-[#8696a0]">{t('Vérification…', 'Checking…')}</p>
          )}
        </div>
      )}
    </Sheet>
  );
}

function RulesSheet({ open, onClose, houseEdge }: { open: boolean; onClose: () => void; houseEdge: number }) {
  const { t } = useLang();
  const rows: [string, string][] = [
    ['Avant chaque vol, place une ou deux mises en pièces Premium.', 'Before each flight, place one or two bets in Premium coins.'],
    ['Le calao décolle et le multiplicateur grimpe tant qu’il vole.', 'The hornbill takes off and the multiplier climbs while it flies.'],
    [
      'Appuie sur « Encaisser » quand tu veux : tu gagnes ta mise × le multiplicateur affiché.',
      'Tap “Cash out” whenever you like: you win your stake × the multiplier shown.',
    ],
    [
      'S’il s’envole avant que tu encaisses, ta mise est perdue. Il peut partir à tout moment, même à 1,00×.',
      'If it flies away before you cash out, your stake is lost. It can leave at any moment, even at 1.00×.',
    ],
    [
      'L’encaissement automatique encaisse pour toi dès que le multiplicateur choisi est atteint.',
      'Auto cash-out cashes out for you as soon as the chosen multiplier is reached.',
    ],
    [
      `Le point d’envol est tiré au hasard et vérifiable. En moyenne, la maison garde ${(houseEdge * 100).toFixed(0)} % des mises : aucune méthode ne gagne à coup sûr.`,
      `The fly-away point is random and verifiable. On average the house keeps ${(houseEdge * 100).toFixed(0)}% of stakes: no method wins for sure.`,
    ],
  ];
  return (
    <Sheet open={open} title={t('Comment jouer', 'How to play')} onClose={onClose}>
      <ol className="flex flex-col gap-3 px-5 pb-6 text-[14.5px] text-[#d1d7db]">
        {rows.map(([fr, en], i) => (
          <li key={fr} className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-amber-400/20 text-[12.5px] font-bold text-amber-300">{i + 1}</span>
            <span>{t(fr, en)}</span>
          </li>
        ))}
        <li className="rounded-2xl bg-[#0b141a] p-3 text-[13px] text-[#aebac1]">
          {t(
            'Bonus Premium bloqué : seules les mises perdues et les gains encaissés à partir de 1,50× comptent pour le débloquer.',
            'Locked Premium bonus: only lost bets and wins cashed out from 1.50× count towards freeing it.',
          )}
        </li>
      </ol>
    </Sheet>
  );
}

export default function CalaoPage() {
  const { t } = useLang();
  const { session, ready } = useProfile();
  const game = useCalao(session?.token);
  const { round, offset, me } = game;
  const demoGame = useCalaoDemo(round, offset);
  /** Demo coins to try the game; guests can only play this way. Real play once signed in, unless chosen. */
  const [demoChosen, setDemoChosen] = useState<boolean | null>(null);
  const demo = demoChosen ?? !session;
  const canPlayReal = !!session && !!me;
  const { gate, notice } = useAdultGate();
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  const [checking, setChecking] = useState<CalaoPastRound | null>(null);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 3_500);
    return () => clearTimeout(timer);
  }, [error]);

  // Take-off and fly-away sounds, once per round.
  const heard = useRef('');
  useEffect(() => {
    if (!round) return;
    const key = `${round.id}:${round.phase}`;
    if (heard.current === key) return;
    const first = heard.current === '';
    heard.current = key;
    if (first) return;
    if (round.phase === 'flying') sfx.calaoTakeOff();
    if (round.phase === 'crashed') sfx.calaoFlyAway();
  }, [round]);

  // Demo bets are shown to their player only, on top of the real bets of the round.
  const bets = [...(demo ? demoGame.bets : []), ...(round?.bets ?? [])];
  const isMine = (b: { id: string; player: string }) => b.id.startsWith('demo-') || (!demo && b.player === me);
  const total = (round?.bets ?? []).reduce((sum, b) => sum + b.stake, 0);

  return (
    <div className="min-h-dvh bg-[#0b141a] text-[#e9edef]">
      <header className="sticky top-0 z-10 bg-[#1f2c33] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-2">
          <BackButton href="/?tab=games" label={t('Retour aux jeux', 'Back to games')} text={t('Jeux', 'Games')} />
          <h1 className="flex flex-1 items-center gap-2 truncate text-[1.25rem] font-medium">
            <CalaoLogo size={28} />
            Calao
          </h1>
          <button type="button" onClick={() => setRules(true)} className="icon-btn size-10" aria-label={t('Comment jouer', 'How to play')}>
            <Icon.Info size={22} />
          </button>
          <CoinBadge />
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-3 px-3 pt-3 pb-10">
        {round && round.history.length > 0 && (
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none]">
            {round.history.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setChecking(h)}
                className={`h-7 shrink-0 rounded-full px-2.5 text-[12.5px] font-bold tabular-nums ${crashTone(h.crash)}`}
                aria-label={t(`Manche à ${formatMultiplier(h.crash)}, vérifier`, `Round at ${formatMultiplier(h.crash)}, check it`)}
              >
                {formatMultiplier(h.crash)}
              </button>
            ))}
          </div>
        )}

        <CalaoSky round={round} offset={offset} />

        {round && !round.open && !demo && (
          <p className="flex items-center gap-2 rounded-2xl bg-amber-500/10 px-3 py-2.5 text-[13.5px] text-amber-200">
            <Icon.Pause size={18} />
            {t('Calao est en pause : aucune nouvelle mise pour le moment.', 'Calao is paused: no new bets for now.')}
          </p>
        )}

        {ready && (
          <div className="flex items-center gap-2">
            <div className="flex flex-1 rounded-full bg-[#1f2c33] p-1" role="tablist" aria-label={t('Mode de jeu', 'Game mode')}>
              {[
                { id: false, label: t('Premium', 'Premium'), icon: <GemIcon size={16} /> },
                { id: true, label: t('Démo', 'Demo'), icon: <CoinIcon size={16} /> },
              ].map((mode) => (
                <button
                  key={String(mode.id)}
                  type="button"
                  role="tab"
                  aria-selected={demo === mode.id}
                  onClick={() => setDemoChosen(mode.id)}
                  className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold transition ${
                    demo === mode.id ? 'bg-[#2a3942] text-[#e9edef]' : 'text-[#8696a0]'
                  }`}
                >
                  {mode.icon}
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {demo && (
          <section className="flex items-center gap-3 rounded-2xl bg-amber-400/10 px-3 py-2.5">
            <CoinIcon size={26} />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] text-amber-200/80">{t('Solde démo · pièces sans valeur', 'Demo balance · coins worth nothing')}</p>
              <p className="text-[17px] font-bold tabular-nums">{demoGame.balance.toLocaleString('fr-FR')}</p>
            </div>
            {demoGame.balance < CALAO_DEMO_COINS && (
              <button type="button" onClick={demoGame.refill} className="flex h-9 items-center gap-1.5 rounded-full bg-amber-400 px-3.5 text-[13.5px] font-semibold text-[#2b1400]">
                <Icon.Refresh size={18} />
                {t('Recharger', 'Top up')}
              </button>
            )}
          </section>
        )}

        {!demo && ready && !session ? (
          <section className="flex flex-col items-center gap-3 rounded-3xl bg-[#1f2c33] p-5 text-center">
            <GemIcon size={34} />
            <p className="text-[14.5px] text-[#d1d7db]">
              {t('Connecte-toi pour miser tes pièces Premium, ou essaie le jeu en mode démo.', 'Sign in to bet your Premium coins, or try the game in demo mode.')}
            </p>
            <Link href="/compte" className="flex h-11 items-center gap-2 rounded-full bg-[#00a884] px-6 text-[15px] font-semibold text-[#0b141a]">
              <Icon.Login size={20} />
              {t('Se connecter', 'Sign in')}
            </Link>
          </section>
        ) : (
          round &&
          (demo || canPlayReal) &&
          [0, 1].map((slot) => (
            <CalaoBetPanel
              key={`${demo ? 'demo' : 'real'}-${slot}`}
              slot={slot}
              round={round}
              offset={offset}
              mine={demo ? demoGame.bets.find((b) => b.slot === slot) : round.bets.find((b) => b.player === me && b.slot === slot)}
              open={demo || round.open}
              demo={demo}
              bet={demo ? demoGame.bet : game.bet}
              cancel={demo ? demoGame.cancel : game.cancel}
              cashOut={demo ? demoGame.cashOut : game.cashOut}
              gate={demo ? (action) => action() : gate}
              onError={setError}
            />
          ))
        )}

        <section className="rounded-3xl bg-[#1f2c33] p-3">
          <h2 className="flex items-center justify-between px-1 pb-2 text-[13px] font-semibold tracking-wide text-[#00a884] uppercase">
            <span>{t(`Mises de la manche · ${bets.length}`, `Bets this round · ${bets.length}`)}</span>
            <span className="flex items-center gap-1 normal-case">
              <GemIcon size={14} />
              <span className="tabular-nums">{total.toLocaleString('fr-FR')}</span>
            </span>
          </h2>
          {bets.length === 0 ? (
            <p className="px-1 py-3 text-center text-[13.5px] text-[#8696a0]">{t('Personne n’a encore misé sur ce vol.', 'Nobody has bet on this flight yet.')}</p>
          ) : (
            <ul className="flex flex-col">
              {bets.map((b) => {
                const lost = round?.phase === 'crashed' && b.cashedAt === null;
                return (
                  <li
                    key={b.id}
                    className={`flex items-center gap-2 rounded-xl px-2 py-1.5 text-[13.5px] ${isMine(b) ? 'bg-amber-400/10' : ''} ${
                      b.cashedAt !== null ? 'text-emerald-200' : lost ? 'text-[#8696a0]' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{b.player}</span>
                    <span className="w-16 text-right tabular-nums">{b.stake.toLocaleString('fr-FR')}</span>
                    <span className="w-14 text-right font-semibold tabular-nums">{b.cashedAt !== null ? formatMultiplier(b.cashedAt) : '—'}</span>
                    <span className="w-20 text-right font-semibold tabular-nums">{b.payout !== null ? `+${b.payout.toLocaleString('fr-FR')}` : lost ? '0' : ''}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <footer className="flex flex-col items-center gap-2 pt-2 text-center text-[12.5px] text-[#8696a0]">
          <CalaoWordmark className="text-2xl" />
          <p>
            {t(
              '18+ · Mise uniquement ce que tu peux te permettre de perdre. Touche un résultat ci-dessus pour vérifier la manche.',
              '18+ · Only stake what you can afford to lose. Tap a result above to check that round.',
            )}
          </p>
        </footer>
      </main>

      {error && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <p role="alert" className="pop-in max-w-sm rounded-2xl bg-[#2a3942] px-4 py-2.5 text-center text-[14px] text-[#e9edef] shadow-2xl">
            {error}
          </p>
        </div>
      )}
      <RulesSheet open={rules} onClose={() => setRules(false)} houseEdge={round?.houseEdge ?? 0.03} />
      <FairnessSheet round={checking} onClose={() => setChecking(null)} />
      {notice}
    </div>
  );
}
