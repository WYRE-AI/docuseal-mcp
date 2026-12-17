/**
 * DocuSeal REST client.
 *
 * Auth: X-Auth-Token: <api_key>
 * Docs: https://www.docuseal.com/docs/api
 *
 * baseUrl is tenant-controlled for self-hosted installs: every call
 * validates + IP-pins the origin and refuses redirects so the API key
 * never follows a cross-origin 3xx.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { normalizeDocusealApiBase } from './base-url.js';
import {
  API_KEY_ENV,
  BASE_URL_ENV,
  GLOBAL_API_BASE,
  isGatewayMode,
  maxUpstreamBytes,
  requestTimeoutMs,
} from './config.js';
import { renderSafe } from './redact.js';
import {
  describeConnectFailure,
  rejectIfRedirect,
  validateAndPinVendorUrl,
  type PinnableRequestInit,
} from './ssrf.js';
import {
  ArgumentError,
  CredentialError,
  DocusealApiError,
  SsrfError,
  type DocusealCredentials,
} from './types.js';
import { VERSION } from './version.js';

const credentialStore = new AsyncLocalStorage<DocusealCredentials>();
const callerSignal = new AsyncLocalStorage<AbortSignal>();

/** Runs a credential-scoped operation and restores the prior credential context. */
export function runWithCredentials<T>(creds: DocusealCredentials, fn: () => T): T {
  return credentialStore.run(creds, fn);
}

/** Secrets in scope for log redaction (never logged themselves). */
export function scopedSecrets(): string[] {
  const c = credentialStore.getStore();
  if (c) {
    return [c.apiKey].filter((s) => typeof s === 'string' && s.length > 0);
  }
  if (isGatewayMode()) return [];
  const apiKey = process.env[API_KEY_ENV]?.trim();
  if (!apiKey) return [];
  return [apiKey];
}

/** Runs fn with the MCP request's cancellation signal. */
export function runWithAbortSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? callerSignal.run(signal, fn) : fn();
}

function requestSignal(): AbortSignal {
  const timeout = AbortSignal.timeout(requestTimeoutMs());
  const caller = callerSignal.getStore();
  return caller ? AbortSignal.any([timeout, caller]) : timeout;
}

/** Resolves credentials from the request context or local environment. */
export function resolveCredentials(): DocusealCredentials {
  const scoped = credentialStore.getStore();
  if (scoped) return scoped;
  if (isGatewayMode()) {
    throw new CredentialError(
      'No DocuSeal credentials on this request. Gateway mode requires X-Docuseal-Api-Key and X-Docuseal-Base-Url headers.',
    );
  }
  const apiKey = process.env[API_KEY_ENV]?.trim();
  const baseUrl = process.env[BASE_URL_ENV]?.trim() || GLOBAL_API_BASE;
  if (!apiKey) {
    throw new CredentialError(`Missing DocuSeal credentials. Set ${API_KEY_ENV} (and optionally ${BASE_URL_ENV}).`);
  }
  return { apiKey, baseUrl };
}

/** Validates credential shapes without changing credential values. */
export function validateCredentialShapes(creds: DocusealCredentials): DocusealCredentials {
  const apiKey = creds.apiKey?.trim();
  const baseUrl = creds.baseUrl?.trim();
  if (!apiKey) throw new CredentialError('DocuSeal apiKey is required.');
  if (!baseUrl) throw new CredentialError('DocuSeal baseUrl is required.');
  if (apiKey.length > 4096) throw new CredentialError('DocuSeal apiKey is too long.');
  if (baseUrl.length > 2048) throw new CredentialError('DocuSeal baseUrl is too long.');
  return { apiKey, baseUrl };
}

function apiPath(path: string): string {
  const cleaned = path.startsWith('/') ? path : `/${path}`;
  if (cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('//')) {
    throw new ArgumentError('Refusing path traversal.');
  }
  // DocuSeal cloud paths are /submissions, /templates, …; self-hosted uses the same
  // relative paths under the normalized …/api base.
  if (!/^\/(submissions|submitters|templates)(\/|$)/.test(cleaned)) {
    throw new ArgumentError('Refusing to call a path outside the DocuSeal REST surface.');
  }
  return cleaned;
}

/** DocuSeal REST request. */
export interface DocusealRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Path relative to the API base, e.g. /submissions or /templates/1/clone */
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
}

function buildUrl(apiBase: string, path: string, query?: DocusealRequest['query']): URL {
  const base = apiBase.endsWith('/') ? apiBase : `${apiBase}/`;
  const url = new URL(path.replace(/^\//, ''), base);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

/** Perform a DocuSeal REST call with X-Auth-Token and SSRF-safe fetch. */
export async function docusealRequest(
  creds: DocusealCredentials,
  req: DocusealRequest,
): Promise<unknown> {
  const validated = validateCredentialShapes(creds);
  const path = apiPath(req.path);
  const normalizedBase = normalizeDocusealApiBase(validated.baseUrl);
  // Pin against the origin (strip /api for self-hosted so DNS+dial targets the host).
  const pinOrigin = new URL(normalizedBase).origin;
  const pinned = await validateAndPinVendorUrl(pinOrigin);
  const url = buildUrl(normalizedBase, path, req.query);

  if (url.origin !== pinned.origin) {
    throw new SsrfError('Refusing to call a host outside the validated DocuSeal origin.');
  }

  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-auth-token': validated.apiKey,
    'user-agent': `docuseal-mcp/${VERSION}`,
  };

  let bodyText: string | undefined;
  if (req.body !== undefined) {
    bodyText = JSON.stringify(req.body);
    headers['content-type'] = 'application/json';
  }

  const signal = requestSignal();
  const init: PinnableRequestInit = {
    method: req.method,
    headers,
    body: bodyText,
    redirect: 'manual',
    signal,
    dispatcher: pinned.dispatcher,
  };

  let res: Response;
  try {
    res = await fetch(url, init);
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined);
      rejectIfRedirect(res, 'DocuSeal API');
    }
    return await readResult(res, `${req.method} ${path}`, [validated.apiKey]);
  } catch (err) {
    if (err instanceof DocusealApiError) throw err;
    const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (aborted) throw new DocusealApiError('The DocuSeal API request timed out or was cancelled.');
    if (err instanceof SsrfError) throw err;
    if (err instanceof ArgumentError || err instanceof CredentialError) throw err;
    const { message, cause } = describeConnectFailure(err);
    throw new DocusealApiError(`${message} (${cause})`);
  } finally {
    try {
      const agent = pinned.dispatcher as { close?: () => Promise<void>; destroy?: () => Promise<void> };
      if (typeof agent.close === 'function') await agent.close();
      else if (typeof agent.destroy === 'function') await agent.destroy();
    } catch {
      // ignore teardown failures; never replace the primary vendor error
    }
  }
}

async function readResult(
  res: Response,
  label: string,
  credentialSecrets: readonly string[],
): Promise<unknown> {
  if (!res.ok) throw await vendorError(res, label, credentialSecrets);

  const text = await readBoundedText(res, maxUpstreamBytes());
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DocusealApiError(`DocuSeal API returned a non-JSON body for ${label}.`, res.status);
  }
}

async function vendorError(
  res: Response,
  label: string,
  credentialSecrets: readonly string[],
): Promise<DocusealApiError> {
  const body = await readBoundedText(res, 64 * 1024).catch(() => '');
  let message: string | undefined;
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === 'string') message = parsed.error;
    else if (typeof parsed.message === 'string') message = parsed.message;
  } catch {
    const trimmed = body.trim();
    message = trimmed && !trimmed.startsWith('<') ? trimmed.slice(0, 500) : undefined;
  }

  const status = res.status;
  const hint =
    status === 401 || status === 403
      ? ': check X-Auth-Token API key'
      : status === 404
        ? ': resource not found'
        : status === 429
          ? ': rate limited'
          : '';
  const safeMsg = message ? renderSafe(message, 500, credentialSecrets) : undefined;
  return new DocusealApiError(
    [`DocuSeal API error (HTTP ${status}) on ${label}${hint}.`, safeMsg].filter(Boolean).join(' '),
    status,
  );
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const tooLarge = () => new DocusealApiError(`DocuSeal API response exceeded ${maxBytes} bytes.`);
  const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (err) {
      const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw aborted
        ? new DocusealApiError('The DocuSeal API request timed out or was cancelled.')
        : new DocusealApiError('The DocuSeal API connection failed while reading the response.', res.status);
    }
    const { done, value } = chunk;
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
