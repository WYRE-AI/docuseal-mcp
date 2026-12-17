import { afterEach, describe, expect, it, vi } from 'vitest';
import { promises as dns } from 'node:dns';
import { docusealRequest, resolveCredentials, runWithCredentials, validateCredentialShapes } from '../client.js';
import { lockGatewayMode, resetGatewayLock } from '../config.js';
import { FAKE_API_KEY, FAKE_BASE_URL, FAKE_SELF_HOSTED, jsonResponse } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetGatewayLock();
  delete process.env.AUTH_MODE;
  delete process.env.DOCUSEAL_API_KEY;
  delete process.env.DOCUSEAL_BASE_URL;
});

function stubPublicDns() {
  vi.spyOn(dns, 'resolve4').mockResolvedValue(['8.8.8.8']);
  vi.spyOn(dns, 'resolve6').mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
}

describe('credentials', () => {
  it('validateCredentialShapes requires apiKey and baseUrl', () => {
    expect(() => validateCredentialShapes({ apiKey: '', baseUrl: FAKE_BASE_URL })).toThrow(/apiKey/i);
    expect(() => validateCredentialShapes({ apiKey: FAKE_API_KEY, baseUrl: '' })).toThrow(/baseUrl/i);
    expect(() => validateCredentialShapes({ apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL })).not.toThrow();
  });

  it('gateway mode never falls back to env', () => {
    lockGatewayMode();
    process.env.DOCUSEAL_API_KEY = FAKE_API_KEY;
    process.env.DOCUSEAL_BASE_URL = FAKE_BASE_URL;
    expect(() => resolveCredentials()).toThrow(/Gateway mode/);
  });

  it('runWithCredentials scopes request credentials', () => {
    lockGatewayMode();
    const creds = { apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL };
    expect(runWithCredentials(creds, () => resolveCredentials())).toEqual(creds);
  });

  it('env mode defaults baseUrl to global cloud when unset', () => {
    process.env.DOCUSEAL_API_KEY = FAKE_API_KEY;
    delete process.env.DOCUSEAL_BASE_URL;
    expect(resolveCredentials()).toEqual({ apiKey: FAKE_API_KEY, baseUrl: 'https://api.docuseal.com' });
  });
});

describe('docusealRequest', () => {
  const creds = { apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL };

  it('injects X-Auth-Token and refuses redirects', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.redirect).toBe('manual');
      expect(init?.method).toBe('GET');
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-auth-token']).toBe(FAKE_API_KEY);
      expect(headers['authorization']).toBeUndefined();
      return jsonResponse({ data: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await docusealRequest(creds, { method: 'GET', path: '/submissions' });
    expect(result).toEqual({ data: [] });
    expect(fetchMock).toHaveBeenCalledOnce();
    const firstCall = fetchMock.mock.calls[0] as unknown as [string | URL | Request, RequestInit?];
    expect(String(firstCall[0])).toBe(`${FAKE_BASE_URL}/submissions`);
  });

  it('normalizes self-hosted base to /api', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async () => jsonResponse({ id: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await docusealRequest(
      { apiKey: FAKE_API_KEY, baseUrl: FAKE_SELF_HOSTED },
      { method: 'GET', path: '/templates/1' },
    );
    const firstCall = fetchMock.mock.calls[0] as unknown as [string | URL | Request, RequestInit?];
    expect(String(firstCall[0])).toBe(`${FAKE_SELF_HOSTED}/api/templates/1`);
  });

  it('rejects SSRF-unsafe baseUrl before fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      docusealRequest({ apiKey: FAKE_API_KEY, baseUrl: 'https://169.254.169.254' }, { method: 'GET', path: '/submissions' }),
    ).rejects.toThrow(/non-public/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects upstream redirects without following them', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } })),
    );
    await expect(docusealRequest(creds, { method: 'GET', path: '/submissions' })).rejects.toThrow(/redirect/i);
  });

  it('refuses paths outside DocuSeal REST surface', async () => {
    await expect(docusealRequest(creds, { method: 'GET', path: '/admin/users' })).rejects.toThrow(/outside/i);
  });

  it('maps 401 into a credential hint without echoing the API key', async () => {
    stubPublicDns();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: `bad ${FAKE_API_KEY}` }, 401)));
    await expect(docusealRequest(creds, { method: 'GET', path: '/submissions' })).rejects.toThrow(/\[REDACTED\]/);
  });

  it('sends JSON body on POST with Content-Type', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      const headers = init?.headers as Record<string, string>;
      expect(headers['content-type']).toBe('application/json');
      expect(headers['x-auth-token']).toBe(FAKE_API_KEY);
      expect(JSON.parse(String(init?.body))).toEqual({ template_id: 1, submitters: [{ email: 'a@b.co' }] });
      return jsonResponse({ id: 9 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await docusealRequest(creds, {
      method: 'POST',
      path: '/submissions',
      body: { template_id: 1, submitters: [{ email: 'a@b.co' }] },
    });
  });
});
