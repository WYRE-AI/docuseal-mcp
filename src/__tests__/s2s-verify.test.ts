import { describe, expect, it } from 'vitest';
import { verifyS2sHeader } from '../s2s-verify.js';
import { FAKE_S2S_SECRET, mintS2s } from './helpers.js';

describe('verifyS2sHeader', () => {
  it('accepts a fresh valid header', () => {
    expect(verifyS2sHeader(mintS2s(FAKE_S2S_SECRET), FAKE_S2S_SECRET)).toBe(true);
  });

  it('rejects empty secret or header', () => {
    expect(verifyS2sHeader(undefined, FAKE_S2S_SECRET)).toBe(false);
    expect(verifyS2sHeader(mintS2s(FAKE_S2S_SECRET), '')).toBe(false);
  });

  it('rejects wrong signature', () => {
    const bad = mintS2s(FAKE_S2S_SECRET).replace(/v1=[0-9a-f]+$/, 'v1=' + 'ab'.repeat(32));
    expect(verifyS2sHeader(bad, FAKE_S2S_SECRET)).toBe(false);
  });

  it('rejects skewed timestamps', () => {
    const old = mintS2s(FAKE_S2S_SECRET, Math.floor(Date.now() / 1000) - 10_000);
    expect(verifyS2sHeader(old, FAKE_S2S_SECRET)).toBe(false);
  });
});
