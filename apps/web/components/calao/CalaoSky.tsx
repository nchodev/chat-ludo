'use client';

import { useEffect, useRef } from 'react';
import { CALAO_BETTING_MS, CALAO_GROWTH, calaoMultiplierAt, calaoTimeTo, type CalaoRoundView } from '@ludo/engine';
import { formatMultiplier, serverClock } from '@/lib/calao';
import { useLang } from '@/lib/i18n';
import { CalaoBirdShape } from './CalaoBird';

const W = 400;
const H = 250;
/** Origin of the flight curve, and the room it has to climb in. */
const OX = 34;
const OY = 206;
const SPAN_X = 318;
const SPAN_Y = 150;
const POINTS = 48;

function Baobab({ x, scale = 1 }: { x: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${H - 30}) scale(${scale})`} fill="#24101f">
      <path d="M-9 0 C-8 -18 -9 -30 -6 -42 L6 -42 C9 -30 8 -18 9 0 Z" />
      <path d="M-6 -40 C-14 -48 -22 -50 -28 -58 M-3 -41 C-6 -52 -4 -60 -8 -68 M3 -41 C6 -52 8 -58 6 -68 M6 -40 C14 -46 22 -50 30 -56" stroke="#24101f" strokeWidth="4" strokeLinecap="round" fill="none" />
      <ellipse cx="-27" cy="-60" rx="9" ry="4" />
      <ellipse cx="-8" cy="-70" rx="8" ry="4" />
      <ellipse cx="7" cy="-70" rx="8" ry="4" />
      <ellipse cx="30" cy="-58" rx="9" ry="4" />
    </g>
  );
}

function Acacia({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} ${H - 26})`} fill="#2d1426">
      <path d="M-1.5 0 L-1 -22 L1 -22 L1.5 0 Z" />
      <path d="M0 -20 L-10 -30 M0 -20 L9 -29" stroke="#2d1426" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="0" cy="-32" rx="26" ry="5" />
    </g>
  );
}

function Clouds() {
  const cloud = (x: number, y: number, s: number) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`} fill="#ffd8c2" opacity=".18">
      <ellipse cx="0" cy="0" rx="22" ry="7" />
      <ellipse cx="14" cy="-4" rx="14" ry="7" />
      <ellipse cx="-12" cy="-2" rx="11" ry="5" />
    </g>
  );
  const set = (dx: number) => [cloud(40 + dx, 60, 1), cloud(170 + dx, 34, 0.8), cloud(290 + dx, 78, 1.2), cloud(360 + dx, 40, 0.7)];
  return <g className="calao-clouds">{[...set(0), ...set(W)]}</g>;
}

/**
 * The sky the hornbill flies in: perched while bets are taken, then climbing along the multiplier
 * curve, then flying off. Drawn every frame from the server clock, without re-rendering React.
 */
export function CalaoSky({ round, offset }: { round: CalaoRoundView | null; offset: number }) {
  const { t } = useLang();
  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const bird = useRef<SVGGElement>(null);
  const big = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const roundRef = useRef(round);
  const offsetRef = useRef(offset);
  const texts = useRef({ takeOff: '', flewAway: '', waiting: '' });
  texts.current = {
    takeOff: t('Décollage dans', 'Take-off in'),
    flewAway: t('Le calao s’est envolé !', 'The hornbill flew away!'),
    waiting: t('Connexion au ciel…', 'Reaching the sky…'),
  };
  useEffect(() => {
    roundRef.current = round;
    offsetRef.current = offset;
  });

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const r = roundRef.current;
      const now = serverClock(offsetRef.current);
      const words = texts.current;
      if (!r) {
        if (big.current) big.current.textContent = '';
        if (caption.current) caption.current.textContent = words.waiting;
        return;
      }
      let elapsed = 0;
      if (r.phase === 'flying') elapsed = Math.max(0, now - r.takeOffAt);
      else if (r.phase === 'crashed' && r.crash) elapsed = calaoTimeTo(r.crash);
      const shown = r.phase === 'crashed' && r.crash ? r.crash : calaoMultiplierAt(elapsed);
      const spanT = Math.max(8_000, elapsed * 1.12);
      const top = Math.max(1.8, Math.exp(CALAO_GROWTH * elapsed) * 1.12);
      const px = (ms: number) => OX + (SPAN_X * ms) / spanT;
      const py = (ms: number) => OY - (SPAN_Y * (Math.exp(CALAO_GROWTH * ms) - 1)) / (top - 1);

      let d = `M${OX} ${OY}`;
      for (let i = 1; i <= POINTS; i++) {
        const ms = (elapsed * i) / POINTS;
        d += ` L${px(ms).toFixed(1)} ${py(ms).toFixed(1)}`;
      }
      const tipX = px(elapsed);
      const tipY = py(elapsed);
      line.current?.setAttribute('d', r.phase === 'betting' ? '' : d);
      area.current?.setAttribute('d', r.phase === 'betting' ? '' : `${d} L${tipX.toFixed(1)} ${OY} Z`);

      // The bird sits at the tip of the curve, nose along its slope; once gone, it glides off.
      const ahead = elapsed + 300;
      const slope = Math.atan2(py(ahead) - tipY, px(ahead) - tipX);
      let angle = Math.max(-35, Math.min(0, (slope * 180) / Math.PI));
      let bx = tipX;
      let by = tipY;
      if (r.phase === 'crashed' && r.crashedAt) {
        const gone = Math.max(0, now - r.crashedAt);
        bx += gone * 0.35;
        by -= gone * 0.22;
        angle = -32;
      } else if (r.phase === 'betting') {
        by += Math.sin(now / 260) * 1.2;
      }
      bird.current?.setAttribute('transform', `translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${angle.toFixed(1)}) translate(-34 -30)`);

      if (big.current) big.current.textContent = r.phase === 'betting' ? '' : formatMultiplier(shown);
      if (caption.current) {
        caption.current.textContent =
          r.phase === 'betting' ? `${words.takeOff} ${Math.max(0, (r.takeOffAt - now) / 1000).toFixed(1)} s` : r.phase === 'crashed' ? words.flewAway : '';
      }
      if (bar.current) {
        const left = r.phase === 'betting' ? Math.max(0, Math.min(1, (r.takeOffAt - now) / CALAO_BETTING_MS)) : 0;
        bar.current.style.transform = `scaleX(${left})`;
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const phase = round?.phase ?? 'betting';
  return (
    <div className={`relative overflow-hidden rounded-3xl ${phase === 'flying' ? 'calao-flying' : ''}`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={t('Le ciel de Calao', 'The Calao sky')}>
        <defs>
          <linearGradient id="calao-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a0b33" />
            <stop offset="0.45" stopColor="#6b1f5c" />
            <stop offset="0.8" stopColor="#d9485f" />
            <stop offset="1" stopColor="#f59e42" />
          </linearGradient>
          <radialGradient id="calao-sun" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#ffe29a" />
            <stop offset="0.6" stopColor="#ffb347" />
            <stop offset="1" stopColor="#ff7b54" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="calao-trail" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={phase === 'crashed' ? '#f43f5e' : '#fbbf24'} stopOpacity=".45" />
            <stop offset="1" stopColor={phase === 'crashed' ? '#f43f5e' : '#fbbf24'} stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill="url(#calao-sky)" />
        {[
          [30, 18],
          [92, 40],
          [150, 14],
          [214, 30],
          [262, 12],
          [330, 26],
          [378, 48],
          [60, 70],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r=".9" fill="#fff" opacity=".55" />
        ))}
        <circle cx="300" cy="212" r="70" fill="url(#calao-sun)" />
        <circle cx="300" cy="212" r="30" fill="#ffd27a" opacity=".9" />
        <Clouds />
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={OX} x2={W - 10} y1={OY - SPAN_Y * f} y2={OY - SPAN_Y * f} stroke="#fff" strokeOpacity=".06" strokeDasharray="3 5" />
        ))}
        <path d="M0 218 C60 206 110 222 170 214 C240 204 300 222 400 210 L400 250 L0 250 Z" fill="#3a1630" />
        <Baobab x={58} scale={0.95} />
        <Acacia x={190} />
        <Baobab x={352} scale={0.75} />
        <path d="M0 232 C80 226 150 238 230 230 C300 224 350 236 400 230 L400 250 L0 250 Z" fill="#1c0b18" />
        <path ref={area} fill="url(#calao-trail)" />
        <path ref={line} fill="none" stroke={phase === 'crashed' ? '#fb7185' : '#fde68a'} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <g ref={bird} className={phase === 'betting' ? 'calao-perched' : ''}>
          <CalaoBirdShape />
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-x-0 top-[16%] flex flex-col items-center gap-1 text-center">
        <div
          ref={big}
          key={`${round?.id}-${phase}`}
          className={`calao-pop text-[44px] leading-none font-bold tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)] ${
            phase === 'crashed' ? 'text-rose-400' : 'text-white'
          }`}
        />
        <div ref={caption} className="text-[15px] font-semibold text-amber-100 drop-shadow" />
      </div>
      <div className="absolute inset-x-6 bottom-3 h-1.5 overflow-hidden rounded-full bg-black/25">
        <div ref={bar} className="h-full origin-left rounded-full bg-amber-300 transition-transform duration-100" style={{ transform: 'scaleX(0)' }} />
      </div>
    </div>
  );
}
