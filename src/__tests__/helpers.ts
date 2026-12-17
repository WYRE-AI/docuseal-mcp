import { createHmac } from 'node:crypto';

export const FAKE_S2S_SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678abcdef90fedcba0987654321';
export const FAKE_API_KEY = 'docuseal-test-api-key-not-real-0123456789abcdef';
export const FAKE_BASE_URL = 'https://api.docuseal.com';
export const FAKE_SELF_HOSTED = 'https://docuseal.example.com';

export const TOOL_COUNT = 24;
export const READ_TOOLS = 7;
export const WRITE_TOOLS = 13;
export const ADMIN_TOOLS = 4;

export function mintS2s(secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`t=${t}`).digest('hex')}`;
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const block = result.content[0];
  if (!block || block.type !== 'text' || typeof block.text !== 'string') {
    throw new Error('expected text content');
  }
  return block.text;
}

export const gatewayHeaders = {
  'x-docuseal-api-key': FAKE_API_KEY,
  'x-docuseal-base-url': FAKE_BASE_URL,
};
