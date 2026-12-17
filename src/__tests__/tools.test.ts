import { afterEach, describe, expect, it, vi } from 'vitest';
import { promises as dns } from 'node:dns';
import { runWithCredentials } from '../client.js';
import { resetGatewayLock } from '../config.js';
import { buildToolset, resetToolsets } from '../tools/index.js';
import { FAKE_API_KEY, FAKE_BASE_URL, jsonResponse, textOf, TOOL_COUNT } from './helpers.js';

const creds = { apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetGatewayLock();
  resetToolsets();
});

function stubPublicDns() {
  vi.spyOn(dns, 'resolve4').mockResolvedValue(['8.8.8.8']);
  vi.spyOn(dns, 'resolve6').mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const toolset = buildToolset(new Set(['read', 'write', 'admin']));
  return runWithCredentials(creds, () => toolset.dispatch(name, args));
}

describe('tool handlers', () => {
  it('registers all 22 tools', () => {
    const toolset = buildToolset(new Set(['read', 'write', 'admin']));
    expect(toolset.tools).toHaveLength(TOOL_COUNT);
  });

  it('list_submissions GETs /submissions with query', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toContain('/submissions?status=pending&limit=5');
      return jsonResponse({ data: [], pagination: { count: 0 } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await call('list_submissions', { status: 'pending', limit: 5 });
    expect(textOf(result)).toContain('pagination');
  });

  it('get_submission GETs by id', async () => {
    stubPublicDns();
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/1001`);
      return jsonResponse({ id: 1001, status: 'completed' });
    }));
    const result = await call('get_submission', { id: 1001 });
    expect(textOf(result)).toContain('1001');
  });

  it('get_submission_documents GETs documents path', async () => {
    stubPublicDns();
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/1001/documents`);
      return jsonResponse([{ name: 'doc', url: 'https://example.com/a.pdf' }]);
    }));
    const result = await call('get_submission_documents', { id: '1001' });
    expect(textOf(result)).toContain('example.com');
  });

  it('create_submission POSTs JSON body', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toMatchObject({
          template_id: 1,
          submitters: [{ email: 'a@b.co' }],
        });
        return jsonResponse({ id: 9 });
      }),
    );
    const result = await call('create_submission', {
      template_id: 1,
      submitters: [{ email: 'a@b.co' }],
    });
    expect(textOf(result)).toContain('"id": 9');
  });

  it('create_submission_from_pdf requires documents', async () => {
    const result = await call('create_submission_from_pdf', { name: 'x' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/documents/i);
  });

  it('create_submission_from_pdf POSTs /submissions/pdf', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/pdf`);
        return jsonResponse({ id: 2 });
      }),
    );
    const result = await call('create_submission_from_pdf', {
      documents: [{ name: 'a.pdf', file: 'base64' }],
    });
    expect(textOf(result)).toContain('"id": 2');
  });

  it('create_submission_from_docx POSTs /submissions/docx and preserves variables', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/docx`);
        expect(JSON.parse(String(init?.body))).toMatchObject({
          documents: [{ name: 'a.docx', file: 'base64' }],
          variables: { customer: 'Acme' },
        });
        return jsonResponse({ id: 3 });
      }),
    );
    const result = await call('create_submission_from_docx', {
      documents: [{ name: 'a.docx', file: 'base64' }],
      variables: { customer: 'Acme' },
    });
    expect(textOf(result)).toContain('"id": 3');
  });

  it('create_submission_from_html requires documents[].html', async () => {
    const missing = await call('create_submission_from_html', { html: ['<p>Hi</p>'] });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/documents/i);

    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/html`);
        return jsonResponse({ id: 4 });
      }),
    );
    const result = await call('create_submission_from_html', {
      documents: [{ html: '<p>Hi {{Name}}</p>' }],
    });
    expect(textOf(result)).toContain('"id": 4');
  });

  it('update_submission PUTs body without id and drops archived', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/5`);
        expect(init?.method).toBe('PUT');
        expect(JSON.parse(String(init?.body))).toEqual({ name: 'Renamed' });
        return jsonResponse({ id: 5 });
      }),
    );
    const result = await call('update_submission', { id: 5, name: 'Renamed', archived: true });
    expect(textOf(result)).toContain('"id": 5');
  });

  it('update_template drops undeclared archived field', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/templates/11`);
        expect(JSON.parse(String(init?.body))).toEqual({ name: 'N' });
        expect(JSON.parse(String(init?.body))).not.toHaveProperty('archived');
        return jsonResponse({ id: 11, updated_at: 't' });
      }),
    );
    const result = await call('update_template', { id: 11, name: 'N', archived: true });
    expect(textOf(result)).toContain('updated_at');
  });

  it('archive_submission DELETEs submission', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/5`);
        expect(init?.method).toBe('DELETE');
        return jsonResponse({ id: 5, archived_at: '2024-01-01T00:00:00Z' });
      }),
    );
    const result = await call('archive_submission', { id: 5 });
    expect(textOf(result)).toContain('archived_at');
  });

  it('unarchive_submission PUTs archived=false', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/submissions/5`);
        expect(init?.method).toBe('PUT');
        expect(JSON.parse(String(init?.body))).toEqual({ archived: false });
        return jsonResponse({ id: 5, archived_at: null });
      }),
    );
    const result = await call('unarchive_submission', { id: 5 });
    expect(textOf(result)).toContain('"id": 5');
  });

  it('unarchive_template PUTs archived=false', async () => {
    stubPublicDns();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe(`${FAKE_BASE_URL}/templates/11`);
        expect(init?.method).toBe('PUT');
        expect(JSON.parse(String(init?.body))).toEqual({ archived: false });
        return jsonResponse({ id: 11 });
      }),
    );
    const result = await call('unarchive_template', { id: 11 });
    expect(textOf(result)).toContain('"id": 11');
  });

  it('list_submitters / get_submitter / update_submitter', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/submitters') && (!init || init.method === 'GET')) return jsonResponse({ data: [] });
      if (u.endsWith('/submitters/7') && init?.method === 'GET') return jsonResponse({ id: 7 });
      if (u.endsWith('/submitters/7') && init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toMatchObject({ send_email: true });
        return jsonResponse({ id: 7, status: 'sent' });
      }
      throw new Error(`unexpected ${init?.method} ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(textOf(await call('list_submitters', {}))).toContain('data');
    expect(textOf(await call('get_submitter', { id: 7 }))).toContain('"id": 7');
    expect(textOf(await call('update_submitter', { id: 7, send_email: true }))).toContain('sent');
  });

  it('template CRUD and archive paths', async () => {
    stubPublicDns();
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      if (u.endsWith('/templates') && method === 'GET') return jsonResponse({ data: [] });
      if (u.endsWith('/templates/11') && method === 'GET') return jsonResponse({ id: 11 });
      if (u.endsWith('/templates/pdf') && method === 'POST') return jsonResponse({ id: 12 });
      if (u.endsWith('/templates/docx') && method === 'POST') return jsonResponse({ id: 13 });
      if (u.endsWith('/templates/html') && method === 'POST') return jsonResponse({ id: 14 });
      if (u.endsWith('/templates/11/clone') && method === 'POST') return jsonResponse({ id: 15 });
      if (u.endsWith('/templates/merge') && method === 'POST') return jsonResponse({ id: 16 });
      if (u.endsWith('/templates/11') && method === 'PUT') return jsonResponse({ id: 11, updated_at: 't' });
      if (u.endsWith('/templates/11/documents') && method === 'PUT') return jsonResponse({ id: 11 });
      if (u.endsWith('/templates/11') && method === 'DELETE') return jsonResponse({ id: 11, archived_at: 't' });
      throw new Error(`unexpected ${method} ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(textOf(await call('list_templates', {}))).toContain('data');
    expect(textOf(await call('get_template', { id: 11 }))).toContain('"id": 11');
    expect(
      textOf(await call('create_template_from_pdf', { documents: [{ name: 'a', file: 'b64' }] })),
    ).toContain('12');
    expect(
      textOf(await call('create_template_from_docx', { documents: [{ name: 'a', file: 'b64' }] })),
    ).toContain('13');
    expect(textOf(await call('create_template_from_html', { html: '<p>{{Name}}</p>' }))).toContain('14');
    expect(textOf(await call('clone_template', { id: 11, name: 'Copy' }))).toContain('15');
    expect(textOf(await call('merge_templates', { template_ids: [1, 2] }))).toContain('16');
    expect(textOf(await call('update_template', { id: 11, name: 'N' }))).toContain('updated_at');
    expect(
      textOf(await call('update_template_documents', { id: 11, documents: [{ name: 'a', file: 'b64' }] })),
    ).toContain('11');
    expect(textOf(await call('archive_template', { id: 11 }))).toContain('archived_at');
  });

  it('rejects unknown tool', async () => {
    const result = await call('not_a_real_tool');
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Unknown tool/);
  });

  it('redacts API key from tool error output', async () => {
    stubPublicDns();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: `nope ${FAKE_API_KEY}` }, 403)));
    const result = await call('list_submissions', {});
    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain(FAKE_API_KEY);
    expect(textOf(result)).toContain('[REDACTED]');
  });
});
