import { describe, expect, it } from 'vitest';
import { isTrustedCloudHost, normalizeDocusealApiBase } from '../base-url.js';
import { SsrfError } from '../types.js';

describe('normalizeDocusealApiBase', () => {
  it('accepts global cloud', () => {
    expect(normalizeDocusealApiBase('https://api.docuseal.com')).toBe('https://api.docuseal.com');
    expect(normalizeDocusealApiBase('https://api.docuseal.com/')).toBe('https://api.docuseal.com');
  });

  it('accepts EU cloud', () => {
    expect(normalizeDocusealApiBase('https://api.docuseal.eu')).toBe('https://api.docuseal.eu');
  });

  it('normalizes self-hosted bare origin to /api', () => {
    expect(normalizeDocusealApiBase('https://docuseal.example.com')).toBe('https://docuseal.example.com/api');
    expect(normalizeDocusealApiBase('https://docuseal.example.com/')).toBe('https://docuseal.example.com/api');
  });

  it('accepts self-hosted already ending in /api', () => {
    expect(normalizeDocusealApiBase('https://docuseal.example.com/api')).toBe('https://docuseal.example.com/api');
    expect(normalizeDocusealApiBase('https://docuseal.example.com/api/')).toBe('https://docuseal.example.com/api');
  });

  it('rejects non-https', () => {
    expect(() => normalizeDocusealApiBase('http://docuseal.example.com')).toThrow(/https/i);
    expect(() => normalizeDocusealApiBase('file:///etc/passwd')).toThrow(/https/i);
  });

  it('rejects embedded credentials', () => {
    expect(() => normalizeDocusealApiBase('https://user:pass@docuseal.example.com')).toThrow(/credentials/i);
  });

  it('rejects unexpected self-hosted paths', () => {
    expect(() => normalizeDocusealApiBase('https://docuseal.example.com/v1')).toThrow(/origin or end with \/api/i);
  });

  it('rejects invalid URL', () => {
    expect(() => normalizeDocusealApiBase('not-a-url')).toThrow(SsrfError);
  });
});

describe('isTrustedCloudHost', () => {
  it('recognizes cloud hosts', () => {
    expect(isTrustedCloudHost('api.docuseal.com')).toBe(true);
    expect(isTrustedCloudHost('api.docuseal.eu')).toBe(true);
    expect(isTrustedCloudHost('docuseal.example.com')).toBe(false);
  });
});
