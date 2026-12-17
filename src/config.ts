/**
 * Tool tiers match the Conduit fleet contract (read / write / admin).
 * Runtime ToolDef.tier matches tool-tiers.json.
 */
export type ToolTier = 'read' | 'write' | 'admin';

/** All tool tiers supported by this server. */
export const ALL_TIERS: readonly ToolTier[] = ['read', 'write', 'admin'];

/** Tool tiers enabled when DOCUSEAL_TOOL_TIERS is unset or blank. */
export const DEFAULT_TIERS: readonly ToolTier[] = ['read', 'write', 'admin'];

/** Environment variables for stdio and AUTH_MODE=env. Never read in gateway mode. */
export const API_KEY_ENV = 'DOCUSEAL_API_KEY';
/** Environment variable carrying the DocuSeal API base URL. */
export const BASE_URL_ENV = 'DOCUSEAL_BASE_URL';

/** Environment variable naming the enabled tool tiers. */
export const TOOL_TIERS_ENV = 'DOCUSEAL_TOOL_TIERS';

/** Request header carrying Conduit's per-request tier narrow (Node lowercases). */
export const TOOL_TIERS_HEADER = 'x-conduit-tool-tiers';

/** Trusted DocuSeal cloud API origins (no /api suffix). */
export const GLOBAL_API_BASE = 'https://api.docuseal.com';
/** EU DocuSeal cloud API origin. */
export const EU_API_BASE = 'https://api.docuseal.eu';

export const TRUSTED_CLOUD_ORIGINS = new Set<string>([GLOBAL_API_BASE, EU_API_BASE]);

/**
 * Parses DOCUSEAL_TOOL_TIERS. Unset or blank means DEFAULT_TIERS. An unknown
 * value throws so a typo fails loudly at startup.
 */
export function parseToolTiers(raw: string | undefined): ReadonlySet<ToolTier> {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return new Set(DEFAULT_TIERS);
  const tiers = new Set<ToolTier>();
  for (const part of trimmed.split(',')) {
    const value = part.trim().toLowerCase();
    if (!value) continue;
    if (!(ALL_TIERS as readonly string[]).includes(value)) {
      throw new Error(`Invalid ${TOOL_TIERS_ENV} entry "${value}". Allowed: ${ALL_TIERS.join(', ')}.`);
    }
    tiers.add(value as ToolTier);
  }
  if (tiers.size === 0) {
    throw new Error(`${TOOL_TIERS_ENV} contains no tiers. Allowed: ${ALL_TIERS.join(', ')}.`);
  }
  return tiers;
}

/**
 * Narrows configured tiers by an optional header value. Absent header = no
 * change. Empty header = no tools. Unknown tokens are ignored (fail closed
 * by omission, never widen).
 */
export function narrowTiers(
  configured: ReadonlySet<ToolTier>,
  header: string | undefined,
): ReadonlySet<ToolTier> {
  if (header === undefined) return configured;
  const requested = new Set<ToolTier>();
  for (const part of header.split(',')) {
    const value = part.trim().toLowerCase();
    if ((ALL_TIERS as readonly string[]).includes(value) && configured.has(value as ToolTier)) {
      requested.add(value as ToolTier);
    }
  }
  return requested;
}

function positiveInt(raw: string | undefined, fallback: number, max: number, min = 1): number {
  const n = Number.parseInt((raw ?? '').trim(), 10);
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(n, max);
}

/** Maximum accepted MCP request body size. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** DocuSeal request timeout in milliseconds. */
export function requestTimeoutMs(): number {
  return positiveInt(process.env.DOCUSEAL_REQUEST_TIMEOUT_MS, 30_000, 120_000);
}

/** Maximum characters retained in successful tool responses. */
export function maxResponseChars(): number {
  return positiveInt(process.env.DOCUSEAL_MAX_RESPONSE_CHARS, 60_000, 1_000_000);
}

/** Maximum bytes retained in successful DocuSeal responses. */
export function maxUpstreamBytes(): number {
  return positiveInt(process.env.DOCUSEAL_MAX_UPSTREAM_BYTES, 4 * 1024 * 1024, 128 * 1024 * 1024);
}

/** Authentication mode: gateway credentials or local environment credentials. */
export type AuthMode = 'gateway' | 'env';

export function parseAuthMode(raw: string | undefined): AuthMode {
  const value = (raw ?? '').trim().toLowerCase() || 'env';
  if (value !== 'gateway' && value !== 'env') {
    throw new Error(`AUTH_MODE must be "gateway" or "env" (got "${(raw ?? '').trim()}").`);
  }
  return value;
}

let gatewayLocked = false;

export function lockGatewayMode(): void {
  gatewayLocked = true;
}

/** Test-only. */
export function resetGatewayLock(): void {
  gatewayLocked = false;
}

export function isGatewayMode(): boolean {
  return gatewayLocked || parseAuthMode(process.env.AUTH_MODE) === 'gateway';
}
