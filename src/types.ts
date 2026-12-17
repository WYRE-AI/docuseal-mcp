/** Per-request DocuSeal credentials (gateway headers or env). */
export interface DocusealCredentials {
  /** API key sent as X-Auth-Token. */
  apiKey: string;
  /**
   * DocuSeal API base:
   * - Global cloud: https://api.docuseal.com
   * - EU cloud: https://api.docuseal.eu
   * - Self-hosted: HTTPS origin (e.g. https://docuseal.example.com) or origin+/api
   */
  baseUrl: string;
}

/** Caller-supplied arguments failed validation. Never reaches DocuSeal. */
export class ArgumentError extends Error {}

/** Credentials are missing or malformed. Messages never contain secrets. */
export class CredentialError extends Error {}

/** SSRF / URL safety rejection. Messages never include credentials. */
export class SsrfError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

/** Any non-2xx, redirect, oversized, malformed, or unreachable upstream response. */
export class DocusealApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
