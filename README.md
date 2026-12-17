# docuseal-mcp

MCP sidecar for the **DocuSeal REST API** (submissions, submitters, templates).

Slug: `docuseal` · Auth: `X-Auth-Token` API key · Docs: [DocuSeal API](https://www.docuseal.com/docs/api)

## Why a WYRE sidecar

DocuSeal’s hosted OAuth MCP has no DCR `registration_endpoint`, so Conduit connects through this sidecar over the REST API instead.

## Credentials

| Field | Header (gateway) | Notes |
| --- | --- | --- |
| `apiKey` | `X-Docuseal-Api-Key` | Sent upstream as `X-Auth-Token` |
| `baseUrl` | `X-Docuseal-Base-Url` | Cloud or self-hosted HTTPS base |

Base URL values:

| Deployment | Example |
| --- | --- |
| Global cloud | `https://api.docuseal.com` |
| EU cloud | `https://api.docuseal.eu` |
| Self-hosted | `https://docuseal.example.com` → normalized to `…/api` |

## SSRF

Self-hosted (and cloud) `baseUrl` values are validated before every outbound call:

1. Require `https:` (reject `http:`, `file:`, …)
2. Reject embedded credentials (`user:pass@`)
3. Resolve DNS and refuse private / loopback / link-local / metadata / reserved addresses
4. Pin the dial to the validated IP set (DNS-rebinding resistant)
5. Use `redirect: "manual"` and refuse any `3xx` (never leak `X-Auth-Token` cross-origin)

Same pattern as `comet-backup-mcp` / `traceless-mcp`.

## Auth / transport

- `AUTH_MODE=gateway` (container default): credentials only from per-request headers; no env fallback
- `CONDUIT_S2S_SECRET`: required for HTTP; startup fails closed on empty/placeholder secrets
- Endpoints: `POST /mcp`, `GET /health`
- S2S: `X-Gateway-S2S` HMAC (`t=<unix>,v1=<hex>`)

Never log credentials or `CONDUIT_S2S_SECRET`.

## Tools (24)

| Tool | Tier | Upstream |
| --- | --- | --- |
| `list_submissions` | read | `GET /submissions` |
| `get_submission` | read | `GET /submissions/{id}` |
| `get_submission_documents` | read | `GET /submissions/{id}/documents` |
| `create_submission` | write | `POST /submissions` |
| `create_submission_from_pdf` | write | `POST /submissions/pdf` (Pro) |
| `create_submission_from_docx` | write | `POST /submissions/docx` (Pro) |
| `create_submission_from_html` | write | `POST /submissions/html` (Pro) |
| `update_submission` | write | `PUT /submissions/{id}` (name/expire only) |
| `archive_submission` | admin | `DELETE /submissions/{id}` (archives) |
| `unarchive_submission` | admin | `PUT /submissions/{id}` `archived=false` |
| `list_submitters` | read | `GET /submitters` |
| `get_submitter` | read | `GET /submitters/{id}` |
| `update_submitter` | write | `PUT /submitters/{id}` |
| `list_templates` | read | `GET /templates` |
| `get_template` | read | `GET /templates/{id}` |
| `create_template_from_pdf` | write | `POST /templates/pdf` (Pro) |
| `create_template_from_docx` | write | `POST /templates/docx` (Pro) |
| `create_template_from_html` | write | `POST /templates/html` (Pro) |
| `clone_template` | write | `POST /templates/{id}/clone` |
| `merge_templates` | write | `POST /templates/merge` (Pro) |
| `update_template` | write | `PUT /templates/{id}` (no archive flag) |
| `update_template_documents` | write | `PUT /templates/{id}/documents` (Pro) |
| `archive_template` | admin | `DELETE /templates/{id}` (archives) |
| `unarchive_template` | admin | `PUT /templates/{id}` `archived=false` |

Runtime `ToolDef.tier` matches `tool-tiers.json`.

## Local development

```bash
cp .env.example .env
npm ci
npm run typecheck
npm run lint
npm test
npm run build

# stdio
DOCUSEAL_API_KEY=… DOCUSEAL_BASE_URL=https://api.docuseal.com node dist/index.js

# http (insecure local only)
MCP_ALLOW_INSECURE_DEV=1 AUTH_MODE=gateway MCP_TRANSPORT=http node dist/http.js
```

## License

Apache-2.0
