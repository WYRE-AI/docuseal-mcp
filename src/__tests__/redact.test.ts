import { describe, expect, it } from 'vitest';
import { REDACTED, redactText, renderSafe } from '../redact.js';
import { FAKE_API_KEY } from './helpers.js';

describe('redact', () => {
  it('redacts exact secret strings', () => {
    expect(redactText(`token=${FAKE_API_KEY}`, [FAKE_API_KEY])).toBe(`token=${REDACTED}`);
  });

  it('redacts short explicitly supplied secrets', () => {
    expect(redactText('denied abc1234', ['abc1234'])).toBe(`denied ${REDACTED}`);
  });

  it('redacts credential-looking object keys', () => {
    const text = renderSafe({ apiKey: 'secret-value-here', name: 'ok' }, 10_000, []);
    expect(text).toContain(REDACTED);
    expect(text).toContain('ok');
    expect(text).not.toContain('secret-value-here');
  });

  it('redacts X-Auth-Token style keys', () => {
    const text = renderSafe({ 'X-Auth-Token': FAKE_API_KEY }, 10_000, []);
    expect(text).toContain(REDACTED);
    expect(text).not.toContain(FAKE_API_KEY);
  });
});
