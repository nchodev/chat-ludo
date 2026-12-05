import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CALAO_MAX_MULTIPLIER,
  DEFAULT_CALAO_CONFIG,
  calaoCapMultiplier,
  calaoMultiplierAt,
  calaoPayout,
  calaoRoundMessage,
  calaoTimeTo,
  crashPointFromDigest,
  parseCalaoAuto,
  validateCalaoConfig,
} from './calao';

const digestOf = (bytes: number[]) => Uint8Array.from([...bytes, ...new Array(32 - bytes.length).fill(0)]);

describe('crashPointFromDigest', () => {
  it('flies off at once for r = 0 under the edge', () => {
    expect(crashPointFromDigest(digestOf([0]), 0.03)).toBe(1);
  });

  it('reaches the cap when r is close to 1', () => {
    expect(crashPointFromDigest(digestOf([255, 255, 255, 255, 255, 255, 255]), 0.03)).toBe(CALAO_MAX_MULTIPLIER);
  });

  it('pays back 1 − edge on average whatever the cash-out', () => {
    const edge = 0.03;
    const seed = randomBytes(32).toString('hex');
    const n = 200_000;
    const crashes = Array.from({ length: n }, (_, i) =>
      crashPointFromDigest(createHmac('sha256', seed).update(calaoRoundMessage(String(i))).digest(), edge),
    );
    for (const target of [1.5, 2, 5]) {
      const back = crashes.filter((c) => c >= target).length * target;
      expect(back / n).toBeGreaterThan(1 - edge - 0.03);
      expect(back / n).toBeLessThan(1 - edge + 0.03);
    }
  });
});

describe('multiplier curve', () => {
  it('starts at 1 and climbs', () => {
    expect(calaoMultiplierAt(0)).toBe(1);
    expect(calaoMultiplierAt(calaoTimeTo(2))).toBe(2);
    expect(calaoMultiplierAt(calaoTimeTo(2) - 200)).toBeLessThan(2);
  });
});

describe('payouts', () => {
  it('floors and caps', () => {
    expect(calaoPayout(100, 2.375, 1_000_000)).toBe(237);
    expect(calaoPayout(50_000, 100, 1_000_000)).toBe(1_000_000);
    expect(calaoCapMultiplier(50_000, 1_000_000)).toBe(20);
  });

  it('checks automatic cash-outs', () => {
    expect(parseCalaoAuto(null)).toBeNull();
    expect(parseCalaoAuto(2.505)).toBe(2.5);
    expect(parseCalaoAuto(1)).toBeUndefined();
    expect(parseCalaoAuto('x')).toBeUndefined();
  });
});

describe('validateCalaoConfig', () => {
  it('accepts the defaults', () => {
    expect(validateCalaoConfig(DEFAULT_CALAO_CONFIG)).toEqual(DEFAULT_CALAO_CONFIG);
  });

  it('refuses inconsistent limits', () => {
    expect(typeof validateCalaoConfig({ ...DEFAULT_CALAO_CONFIG, minBet: 60_000 })).toBe('string');
    expect(typeof validateCalaoConfig({ ...DEFAULT_CALAO_CONFIG, houseEdge: 0.5 })).toBe('string');
    expect(typeof validateCalaoConfig({ ...DEFAULT_CALAO_CONFIG, maxPayout: 60_000 })).toBe('string');
  });
});
