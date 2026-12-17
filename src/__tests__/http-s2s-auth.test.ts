import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as dns } from 'node:dns';
import { resetGatewayLock } from '../config.js';
import { resolveHttpConfig, s2sSecretProblem, startHttpServer, StartupError, type HttpConfig } from '../http.js';
import { S2S_HEADER } from '../s2s-verify.js';
import { resetToolsets } from '../tools/index.js';
import {
  FAKE_API_KEY,
  FAKE_BASE_URL,
  FAKE_S2S_SECRET,
  gatewayHeaders,
  jsonResponse,
  mintS2s,
  TOOL_COUNT,
} from './helpers.js';

const ENV_KEYS = [
  'AUTH_MODE',
  'CONDUIT_S2S_SECRET',
  'MCP_ALLOW_INSECURE_DEV',
  'MCP_HTTP_HOST',
  'MCP_HTTP_PORT',
  'MCP_ALLOWED_HOSTS',
  'DOCUSEAL_API_KEY',
  'DOCUSEAL_BASE_URL',
  'DOCUSEAL_TOOL_TIERS',
];
const saved = new Map(ENV_KEYS.map((k) => [k, process.env[k]]));
const servers: Server[] = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetGatewayLock();
  resetToolsets();
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function listen(overrides: Partial<HttpConfig> = {}): Promise<number> {
  const config: HttpConfig = {
    s2sSecret: FAKE_S2S_SECRET,
    host: '127.0.0.1',
    port: 0,
    authMode: 'gateway',
    allowedHosts: null,
    ...overrides,
  };
  const server = await startHttpServer(config);
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

function post(port: number, body: string, headers: Record<string, string> = {}) {
  return realFetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body,
  });
}

describe('resolveHttpConfig', () => {
  it('refuses empty CONDUIT_S2S_SECRET', () => {
    expect(() =>
      resolveHttpConfig({ MCP_TRANSPORT: 'http', AUTH_MODE: 'gateway', MCP_HTTP_HOST: '0.0.0.0' }),
    ).toThrow(/CONDUIT_S2S_SECRET is empty/);
  });

  it.each([
    ['changeme', /placeholder/],
    ['replace-with-a-real-secret-0123456789abcdef', /placeholder/],
    ['a'.repeat(64), /repeated/],
  ])('refuses weak secret %j', (secret, why) => {
    expect(s2sSecretProblem(secret)).toMatch(why);
    expect(() => resolveHttpConfig({ CONDUIT_S2S_SECRET: secret, AUTH_MODE: 'gateway' })).toThrow(StartupError);
  });
});

describe('HTTP S2S + gateway', () => {
  it('serves /health without auth', async () => {
    const port = await listen();
    const res = await realFetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; mode: string };
    expect(body.status).toBe('ok');
    expect(body.mode).toBe('gateway');
  });

  it('rejects /mcp without S2S header', async () => {
    const port = await listen();
    const res = await post(port, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {
      ...gatewayHeaders,
    });
    expect(res.status).toBe(401);
  });

  it('rejects /mcp with missing DocuSeal credential headers', async () => {
    const port = await listen();
    const res = await post(port, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {
      [S2S_HEADER]: mintS2s(FAKE_S2S_SECRET),
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/X-Docuseal-Api-Key/i);
  });

  it('lists tools when S2S + credentials are valid', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['8.8.8.8']);
    vi.spyOn(dns, 'resolve6').mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: [] })));

    const port = await listen();
    const res = await post(port, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {
      [S2S_HEADER]: mintS2s(FAKE_S2S_SECRET),
      ...gatewayHeaders,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { tools?: unknown[] } };
    expect(body.result?.tools).toHaveLength(TOOL_COUNT);
  });

  it('does not leak API key in logs/errors on bad upstream', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['8.8.8.8']);
    vi.spyOn(dns, 'resolve6').mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: `denied ${FAKE_API_KEY}` }, 401)));

    const port = await listen();
    const res = await post(
      port,
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_submissions', arguments: {} },
      }),
      {
        [S2S_HEADER]: mintS2s(FAKE_S2S_SECRET),
        ...gatewayHeaders,
        'x-docuseal-base-url': FAKE_BASE_URL,
      },
    );
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain(FAKE_API_KEY);
    expect(text).toMatch(/REDACTED|Error/i);
  });
});
