/**
 * Normalize DocuSeal API base URLs before SSRF validation.
 *
 * Cloud:
 *   https://api.docuseal.com  → https://api.docuseal.com
 *   https://api.docuseal.eu   → https://api.docuseal.eu
 *
 * Self-hosted:
 *   https://docuseal.example.com      → https://docuseal.example.com/api
 *   https://docuseal.example.com/     → https://docuseal.example.com/api
 *   https://docuseal.example.com/api  → https://docuseal.example.com/api
 *   https://docuseal.example.com/api/ → https://docuseal.example.com/api
 */
import { EU_API_BASE, GLOBAL_API_BASE, TRUSTED_CLOUD_ORIGINS } from './config.js';
import { SsrfError } from './types.js';

const CLOUD_HOSTS = new Set(['api.docuseal.com', 'api.docuseal.eu']);

/** True when the hostname is a DocuSeal cloud API host. */
export function isTrustedCloudHost(hostname: string): boolean {
  return CLOUD_HOSTS.has(hostname.toLowerCase());
}

/**
 * Parse and normalize a DocuSeal base URL string to an absolute API base
 * (no trailing slash). Does not perform DNS/SSRF checks — callers must.
 */
export function normalizeDocusealApiBase(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new SsrfError('URL is required.');

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new SsrfError('Invalid URL.');
  }

  if (url.protocol !== 'https:') {
    throw new SsrfError('URL must use https.');
  }
  if (url.username || url.password) {
    throw new SsrfError('URL must not include credentials.');
  }
  if (!url.hostname) {
    throw new SsrfError('URL is missing a hostname.');
  }

  const host = url.hostname.toLowerCase();
  if (isTrustedCloudHost(host)) {
    const origin = host === 'api.docuseal.eu' ? EU_API_BASE : GLOBAL_API_BASE;
    if (!TRUSTED_CLOUD_ORIGINS.has(origin)) {
      throw new SsrfError('URL points to an unexpected DocuSeal cloud origin.');
    }
    return origin;
  }

  const path = url.pathname.replace(/\/+$/, '') || '';
  if (path === '' || path === '/api') {
    return `${url.origin}/api`;
  }
  throw new SsrfError('Self-hosted DocuSeal base URL must be an HTTPS origin or end with /api.');
}
