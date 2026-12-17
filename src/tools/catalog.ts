/**
 * DocuSeal REST tools. Tiers: read / write / admin.
 * Archive tools are admin (destructiveHint) — DocuSeal archives, never permanently deletes.
 * Pro-plan endpoints note the Pro requirement in their descriptions.
 */
import { z } from 'zod';
import { docusealRequest } from '../client.js';
import type { ToolTier } from '../config.js';
import type { ToolArgs, ToolDef } from './types.js';
import { JsonArraySchema, JsonObjectSchema, NonEmptyJsonArraySchema, parseArgs } from './validate.js';

type Annotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

function annotationsForTier(tier: ToolTier): Annotations {
  switch (tier) {
    case 'read':
      return { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
    case 'write':
      return { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
    case 'admin':
      return { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true };
    default: {
      const _exhaustive: never = tier;
      throw new Error(`Unhandled tool tier: ${String(_exhaustive)}`);
    }
  }
}

function defineTool(
  name: string,
  tier: ToolTier,
  description: string,
  properties: ToolDef['tool']['inputSchema']['properties'],
  required: string[],
  handler: ToolDef['handler'],
): ToolDef {
  return {
    tier,
    tool: {
      name,
      description,
      inputSchema: {
        type: 'object',
        properties: properties ?? {},
        ...(required.length ? { required } : {}),
        additionalProperties: false,
      },
      annotations: annotationsForTier(tier),
    },
    handler,
  };
}

const IdSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
});

const ListSubmissionsSchema = z.object({
  template_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).optional(),
  status: z.enum(['completed', 'declined', 'expired', 'pending']).optional(),
  q: z.string().max(512).optional(),
  slug: z.string().max(128).optional(),
  template_folder: z.string().max(256).optional(),
  archived: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  after: z.number().int().positive().optional(),
  before: z.number().int().positive().optional(),
});

const CreateSubmissionSchema = z.object({
  template_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  submitters: JsonArraySchema,
  send_email: z.boolean().optional(),
  send_sms: z.boolean().optional(),
  order: z.enum(['random', 'preserved']).optional(),
  completed_redirect_url: z.string().max(2048).optional(),
  bcc_completed: z.string().max(320).optional(),
  reply_to: z.string().max(320).optional(),
  expire_at: z.string().max(64).optional(),
  variables: JsonObjectSchema.optional(),
  message: JsonObjectSchema.optional(),
}).passthrough();

const CreateFromDocumentsSchema = z
  .object({
    documents: NonEmptyJsonArraySchema,
    name: z.string().max(512).optional(),
    submitters: JsonArraySchema.optional(),
    send_email: z.boolean().optional(),
    send_sms: z.boolean().optional(),
    order: z.enum(['random', 'preserved']).optional(),
    completed_redirect_url: z.string().max(2048).optional(),
    bcc_completed: z.string().max(320).optional(),
    reply_to: z.string().max(320).optional(),
    expire_at: z.string().max(64).optional(),
    template_ids: z.array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)])).optional(),
    message: JsonObjectSchema.optional(),
  })
  .passthrough();

/** DOCX one-off submissions support top-level dynamic content `variables`. */
const CreateFromDocxSchema = CreateFromDocumentsSchema.extend({
  variables: JsonObjectSchema.optional(),
});

/** HTML one-off submissions require documents[].html (no top-level html). */
const CreateFromHtmlSchema = z
  .object({
    documents: NonEmptyJsonArraySchema,
    name: z.string().max(512).optional(),
    submitters: JsonArraySchema.optional(),
    send_email: z.boolean().optional(),
    send_sms: z.boolean().optional(),
    order: z.enum(['random', 'preserved']).optional(),
    completed_redirect_url: z.string().max(2048).optional(),
    bcc_completed: z.string().max(320).optional(),
    reply_to: z.string().max(320).optional(),
    expire_at: z.string().max(64).optional(),
    template_ids: z.array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)])).optional(),
    message: JsonObjectSchema.optional(),
  })
  .passthrough();

const UpdateSubmissionSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
  name: z.string().max(512).optional(),
  expire_at: z.union([z.string().max(64), z.null()]).optional(),
  // archived is intentionally omitted from write tier; use archive_* / unarchive_* (admin).
});

const ListSubmittersSchema = z.object({
  submission_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).optional(),
  q: z.string().max(512).optional(),
  slug: z.string().max(128).optional(),
  completed: z.boolean().optional(),
  external_id: z.string().max(256).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  after: z.number().int().positive().optional(),
  before: z.number().int().positive().optional(),
});

const UpdateSubmitterSchema = z
  .object({
    id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
    name: z.string().max(512).optional(),
    email: z.string().max(320).optional(),
    phone: z.string().max(32).optional(),
    values: JsonObjectSchema.optional(),
    external_id: z.string().max(256).optional(),
    send_email: z.boolean().optional(),
    send_sms: z.boolean().optional(),
    reply_to: z.string().max(320).optional(),
    completed: z.boolean().optional(),
    metadata: JsonObjectSchema.optional(),
    completed_redirect_url: z.string().max(2048).optional(),
    require_phone_2fa: z.boolean().optional(),
    require_email_2fa: z.boolean().optional(),
    message: JsonObjectSchema.optional(),
    fields: JsonArraySchema.optional(),
  })
  .passthrough();

const ListTemplatesSchema = z.object({
  q: z.string().max(512).optional(),
  slug: z.string().max(128).optional(),
  external_id: z.string().max(256).optional(),
  folder: z.string().max(256).optional(),
  archived: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  after: z.number().int().positive().optional(),
  before: z.number().int().positive().optional(),
});

const CreateTemplateFromDocumentsSchema = z
  .object({
    documents: NonEmptyJsonArraySchema,
    name: z.string().max(512).optional(),
    folder_name: z.string().max(256).optional(),
    external_id: z.string().max(256).optional(),
    shared_link: z.boolean().optional(),
  })
  .passthrough();

const CreateTemplateFromHtmlSchema = z
  .object({
    // Template HTML allows top-level html (single doc) or documents[] (multi-doc).
    html: z.string().min(1).optional(),
    html_header: z.string().max(100_000).optional(),
    html_footer: z.string().max(100_000).optional(),
    size: z.string().max(32).optional(),
    documents: JsonArraySchema.optional(),
    name: z.string().max(512).optional(),
    folder_name: z.string().max(256).optional(),
    external_id: z.string().max(256).optional(),
    shared_link: z.boolean().optional(),
  })
  .passthrough()
  .superRefine((val, ctx) => {
    if (!val.html && !val.documents) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'html or documents is required.',
        path: ['html'],
      });
    }
  });

const CloneTemplateSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
  name: z.string().max(512).optional(),
  folder_name: z.string().max(256).optional(),
  external_id: z.string().max(256).optional(),
});

const MergeTemplatesSchema = z
  .object({
    template_ids: z.array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)])).min(2),
    name: z.string().max(512).optional(),
    folder_name: z.string().max(256).optional(),
    external_id: z.string().max(256).optional(),
    shared_link: z.boolean().optional(),
  })
  .passthrough();

const UpdateTemplateSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
  name: z.string().max(512).optional(),
  external_id: z.string().max(256).optional(),
  folder_name: z.string().max(256).optional(),
  roles: z.array(z.string().max(128)).optional(),
  // archived is intentionally omitted from write tier; use archive_* / unarchive_* (admin).
});

const UpdateTemplateDocumentsSchema = z
  .object({
    id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => Number(v)),
    documents: JsonArraySchema.optional(),
    merge: z.boolean().optional(),
  })
  .passthrough()
  .superRefine((val, ctx) => {
    if (!val.documents) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'documents is required.', path: ['documents'] });
    }
  });

function stripId<T extends { id: number }>(parsed: T): Omit<T, 'id'> {
  const { id: _id, ...rest } = parsed;
  return rest;
}

export const CATALOG_TOOLS: readonly ToolDef[] = [
  // ── Submissions (read) ──────────────────────────────────────────────
  defineTool(
    'list_submissions',
    'read',
    'List DocuSeal submissions with optional filters (template, status, search, pagination).',
    {
      template_id: { type: 'integer', description: 'Filter by template ID.' },
      status: {
        type: 'string',
        description: 'Filter by status.',
        enum: ['completed', 'declined', 'expired', 'pending'],
      },
      q: { type: 'string', description: 'Partial match on submitter name, email, or phone.' },
      slug: { type: 'string', description: 'Filter by unique submission slug.' },
      template_folder: { type: 'string', description: 'Filter by template folder name.' },
      archived: { type: 'boolean', description: 'true = archived only; false = active only.' },
      limit: { type: 'integer', description: 'Page size (1–100, default 10).' },
      after: { type: 'integer', description: 'Cursor: return IDs less than this value.' },
      before: { type: 'integer', description: 'Cursor: return IDs greater than this value.' },
    },
    [],
    async (args: ToolArgs, creds) => {
      const q = parseArgs(ListSubmissionsSchema, args);
      return docusealRequest(creds, { method: 'GET', path: '/submissions', query: q });
    },
  ),

  defineTool(
    'get_submission',
    'read',
    'Get a DocuSeal submission by ID, including submitters and template metadata.',
    { id: { type: 'integer', description: 'Submission ID.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'GET', path: `/submissions/${id}` });
    },
  ),

  defineTool(
    'get_submission_documents',
    'read',
    'Get signed/combined document URLs for a DocuSeal submission.',
    { id: { type: 'integer', description: 'Submission ID.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'GET', path: `/submissions/${id}/documents` });
    },
  ),

  // ── Submissions (write) ─────────────────────────────────────────────
  defineTool(
    'create_submission',
    'write',
    'Create a DocuSeal signature request (submission) from an existing template and send it to submitters.',
    {
      template_id: { type: 'integer', description: 'Template ID to send.' },
      submitters: {
        type: 'array',
        description: 'Submitters (signers) with email/phone/role/values.',
        items: { type: 'object' },
      },
      send_email: { type: 'boolean', description: 'Send signature emails (default true).' },
      send_sms: { type: 'boolean', description: 'Send signature SMS (default false).' },
      order: { type: 'string', enum: ['random', 'preserved'], description: 'Submitter email order.' },
      completed_redirect_url: { type: 'string', description: 'Redirect URL after completion.' },
      bcc_completed: { type: 'string', description: 'BCC address for completed documents.' },
      reply_to: { type: 'string', description: 'Reply-To for notification emails.' },
      expire_at: { type: 'string', description: 'Expiration timestamp.' },
      variables: { type: 'object', description: 'Dynamic template variables.' },
      message: { type: 'object', description: 'Custom email subject/body.' },
    },
    ['template_id', 'submitters'],
    async (args, creds) => {
      const body = parseArgs(CreateSubmissionSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/submissions', body });
    },
  ),

  defineTool(
    'create_submission_from_pdf',
    'write',
    'Create a one-off DocuSeal submission from PDF document(s). Requires a DocuSeal Pro plan.',
    {
      documents: {
        type: 'array',
        description: 'PDF documents with name + base64/URL file (and optional fields).',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Submission name.' },
      submitters: { type: 'array', description: 'Submitters for the request.', items: { type: 'object' } },
      send_email: { type: 'boolean', description: 'Send signature emails (default true).' },
      send_sms: { type: 'boolean', description: 'Send signature SMS (default false).' },
      order: { type: 'string', enum: ['random', 'preserved'], description: 'Submitter email order.' },
      completed_redirect_url: { type: 'string', description: 'Redirect URL after completion.' },
      bcc_completed: { type: 'string', description: 'BCC address for completed documents.' },
      reply_to: { type: 'string', description: 'Reply-To for notification emails.' },
      expire_at: { type: 'string', description: 'Expiration timestamp.' },
      template_ids: { type: 'array', description: 'Optional existing template IDs to include.', items: { type: 'integer' } },
      message: { type: 'object', description: 'Custom email subject/body.' },
    },
    ['documents'],
    async (args, creds) => {
      const body = parseArgs(CreateFromDocumentsSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/submissions/pdf', body });
    },
  ),

  defineTool(
    'create_submission_from_docx',
    'write',
    'Create a one-off DocuSeal submission from DOCX document(s). Requires a DocuSeal Pro plan.',
    {
      documents: {
        type: 'array',
        description: 'DOCX documents with name + base64/URL file (and optional fields).',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Submission name.' },
      variables: {
        type: 'object',
        description: 'Dynamic DOCX content variables (e.g. [[variable_name]] replacements).',
      },
      submitters: { type: 'array', description: 'Submitters for the request.', items: { type: 'object' } },
      send_email: { type: 'boolean', description: 'Send signature emails (default true).' },
      send_sms: { type: 'boolean', description: 'Send signature SMS (default false).' },
      order: { type: 'string', enum: ['random', 'preserved'], description: 'Submitter email order.' },
      completed_redirect_url: { type: 'string', description: 'Redirect URL after completion.' },
      bcc_completed: { type: 'string', description: 'BCC address for completed documents.' },
      reply_to: { type: 'string', description: 'Reply-To for notification emails.' },
      expire_at: { type: 'string', description: 'Expiration timestamp.' },
      template_ids: { type: 'array', description: 'Optional existing template IDs to include.', items: { type: 'integer' } },
      message: { type: 'object', description: 'Custom email subject/body.' },
    },
    ['documents'],
    async (args, creds) => {
      const body = parseArgs(CreateFromDocxSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/submissions/docx', body });
    },
  ),

  defineTool(
    'create_submission_from_html',
    'write',
    'Create a one-off DocuSeal submission from HTML documents. Requires a DocuSeal Pro plan. Each documents[] item must include an html string (and may include html_header, html_footer, size).',
    {
      documents: {
        type: 'array',
        description: 'Documents built from HTML. Each item needs an html string with field tags; optional html_header, html_footer, size, name.',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Submission name.' },
      submitters: { type: 'array', description: 'Submitters for the request.', items: { type: 'object' } },
      send_email: { type: 'boolean', description: 'Send signature emails (default true).' },
      send_sms: { type: 'boolean', description: 'Send signature SMS (default false).' },
      order: { type: 'string', enum: ['random', 'preserved'], description: 'Submitter email order.' },
      completed_redirect_url: { type: 'string', description: 'Redirect URL after completion.' },
      bcc_completed: { type: 'string', description: 'BCC address for completed documents.' },
      reply_to: { type: 'string', description: 'Reply-To for notification emails.' },
      expire_at: { type: 'string', description: 'Expiration timestamp.' },
      template_ids: { type: 'array', description: 'Optional existing template IDs to include.', items: { type: 'integer' } },
      message: { type: 'object', description: 'Custom email subject/body.' },
    },
    ['documents'],
    async (args, creds) => {
      const body = parseArgs(CreateFromHtmlSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/submissions/html', body });
    },
  ),

  defineTool(
    'update_submission',
    'write',
    'Update a DocuSeal submission name or expiration. Archiving is admin-only via archive_submission.',
    {
      id: { type: 'integer', description: 'Submission ID.' },
      name: { type: 'string', description: 'New submission name.' },
      expire_at: { type: ['string', 'null'], description: 'Expiration timestamp, or null to clear.' },
    },
    ['id'],
    async (args, creds) => {
      const parsed = parseArgs(UpdateSubmissionSchema, args);
      const body = stripId(parsed);
      return docusealRequest(creds, { method: 'PUT', path: `/submissions/${parsed.id}`, body });
    },
  ),

  defineTool(
    'archive_submission',
    'admin',
    'Archive a DocuSeal submission (soft-delete via DELETE). DocuSeal archives submissions; this never permanently deletes them. Restore with unarchive_submission.',
    { id: { type: 'integer', description: 'Submission ID to archive.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'DELETE', path: `/submissions/${id}` });
    },
  ),

  defineTool(
    'unarchive_submission',
    'admin',
    'Unarchive a DocuSeal submission (PUT archived=false). Admin-only restore path after archive_submission.',
    { id: { type: 'integer', description: 'Submission ID to unarchive.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'PUT', path: `/submissions/${id}`, body: { archived: false } });
    },
  ),

  // ── Submitters ──────────────────────────────────────────────────────
  defineTool(
    'list_submitters',
    'read',
    'List DocuSeal submitters (signers) with optional filters and pagination.',
    {
      submission_id: { type: 'integer', description: 'Filter by submission ID.' },
      q: { type: 'string', description: 'Partial match on name, email, or phone.' },
      slug: { type: 'string', description: 'Filter by submitter slug.' },
      completed: { type: 'boolean', description: 'Filter by completion status.' },
      external_id: { type: 'string', description: 'Filter by external ID.' },
      limit: { type: 'integer', description: 'Page size (1–100).' },
      after: { type: 'integer', description: 'Cursor: return IDs less than this value.' },
      before: { type: 'integer', description: 'Cursor: return IDs greater than this value.' },
    },
    [],
    async (args, creds) => {
      const q = parseArgs(ListSubmittersSchema, args);
      return docusealRequest(creds, { method: 'GET', path: '/submitters', query: q });
    },
  ),

  defineTool(
    'get_submitter',
    'read',
    'Get a DocuSeal submitter by ID, including field values and documents.',
    { id: { type: 'integer', description: 'Submitter ID.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'GET', path: `/submitters/${id}` });
    },
  ),

  defineTool(
    'update_submitter',
    'write',
    'Update a DocuSeal submitter: resend email/SMS, update fields/values, mark completed, or change contact details.',
    {
      id: { type: 'integer', description: 'Submitter ID.' },
      name: { type: 'string', description: 'Submitter name.' },
      email: { type: 'string', description: 'Submitter email.' },
      phone: { type: 'string', description: 'Submitter phone (E.164).' },
      values: { type: 'object', description: 'Pre-filled field values keyed by field name.' },
      external_id: { type: 'string', description: 'Application-specific external ID.' },
      send_email: { type: 'boolean', description: 'Set true to re-send the signature email.' },
      send_sms: { type: 'boolean', description: 'Set true to re-send the signature SMS.' },
      reply_to: { type: 'string', description: 'Reply-To for notification emails.' },
      completed: { type: 'boolean', description: 'Mark submitter completed / auto-signed.' },
      metadata: { type: 'object', description: 'Additional metadata.' },
      completed_redirect_url: { type: 'string', description: 'Per-submitter redirect URL.' },
      require_phone_2fa: { type: 'boolean', description: 'Require phone 2FA.' },
      require_email_2fa: { type: 'boolean', description: 'Require email 2FA.' },
      message: { type: 'object', description: 'Custom email subject/body.' },
      fields: { type: 'array', description: 'Detailed field configurations.', items: { type: 'object' } },
    },
    ['id'],
    async (args, creds) => {
      const parsed = parseArgs(UpdateSubmitterSchema, args);
      const body = stripId(parsed);
      return docusealRequest(creds, { method: 'PUT', path: `/submitters/${parsed.id}`, body });
    },
  ),

  // ── Templates (read) ────────────────────────────────────────────────
  defineTool(
    'list_templates',
    'read',
    'List DocuSeal templates with optional search, folder, and pagination filters.',
    {
      q: { type: 'string', description: 'Partial match on template name.' },
      slug: { type: 'string', description: 'Filter by template slug.' },
      external_id: { type: 'string', description: 'Filter by external ID.' },
      folder: { type: 'string', description: 'Filter by folder name.' },
      archived: { type: 'boolean', description: 'true = archived only; false = active only.' },
      limit: { type: 'integer', description: 'Page size (1–100).' },
      after: { type: 'integer', description: 'Cursor: return IDs less than this value.' },
      before: { type: 'integer', description: 'Cursor: return IDs greater than this value.' },
    },
    [],
    async (args, creds) => {
      const q = parseArgs(ListTemplatesSchema, args);
      return docusealRequest(creds, { method: 'GET', path: '/templates', query: q });
    },
  ),

  defineTool(
    'get_template',
    'read',
    'Get a DocuSeal template by ID, including documents and fields.',
    { id: { type: 'integer', description: 'Template ID.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'GET', path: `/templates/${id}` });
    },
  ),

  // ── Templates (write) ───────────────────────────────────────────────
  defineTool(
    'create_template_from_pdf',
    'write',
    'Create a DocuSeal fillable template from PDF document(s). Requires a DocuSeal Pro plan.',
    {
      documents: {
        type: 'array',
        description: 'PDF documents with name + base64/URL file (and optional fields).',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Template name.' },
      folder_name: { type: 'string', description: 'Folder to create the template in.' },
      external_id: { type: 'string', description: 'Application-specific external ID (upserts if exists).' },
      shared_link: { type: 'boolean', description: 'Allow shared-link submissions (default true).' },
    },
    ['documents'],
    async (args, creds) => {
      const body = parseArgs(CreateTemplateFromDocumentsSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/templates/pdf', body });
    },
  ),

  defineTool(
    'create_template_from_docx',
    'write',
    'Create a DocuSeal fillable template from DOCX document(s). Requires a DocuSeal Pro plan.',
    {
      documents: {
        type: 'array',
        description: 'DOCX documents with name + base64/URL file (and optional fields).',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Template name.' },
      folder_name: { type: 'string', description: 'Folder to create the template in.' },
      external_id: { type: 'string', description: 'Application-specific external ID (upserts if exists).' },
      shared_link: { type: 'boolean', description: 'Allow shared-link submissions (default true).' },
    },
    ['documents'],
    async (args, creds) => {
      const body = parseArgs(CreateTemplateFromDocumentsSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/templates/docx', body });
    },
  ),

  defineTool(
    'create_template_from_html',
    'write',
    'Create a DocuSeal fillable template from HTML content. Requires a DocuSeal Pro plan. Provide top-level html (single document) or documents[] (multi-document).',
    {
      html: { type: 'string', description: 'HTML template with field tags (single-document shortcut).' },
      html_header: { type: 'string', description: 'HTML header repeated on every page.' },
      html_footer: { type: 'string', description: 'HTML footer repeated on every page.' },
      size: { type: 'string', description: 'Page size (e.g. Letter, A4).' },
      documents: {
        type: 'array',
        description: 'Multi-document HTML templates (each item needs html).',
        items: { type: 'object' },
      },
      name: { type: 'string', description: 'Template name.' },
      folder_name: { type: 'string', description: 'Folder to create the template in.' },
      external_id: { type: 'string', description: 'Application-specific external ID.' },
      shared_link: { type: 'boolean', description: 'Allow shared-link submissions (default true).' },
    },
    [],
    async (args, creds) => {
      const body = parseArgs(CreateTemplateFromHtmlSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/templates/html', body });
    },
  ),

  defineTool(
    'clone_template',
    'write',
    'Clone an existing DocuSeal template into a new template.',
    {
      id: { type: 'integer', description: 'Source template ID.' },
      name: { type: 'string', description: 'Name for the cloned template.' },
      folder_name: { type: 'string', description: 'Folder for the clone.' },
      external_id: { type: 'string', description: 'External ID for the clone.' },
    },
    ['id'],
    async (args, creds) => {
      const parsed = parseArgs(CloneTemplateSchema, args);
      const body = stripId(parsed);
      return docusealRequest(creds, { method: 'POST', path: `/templates/${parsed.id}/clone`, body });
    },
  ),

  defineTool(
    'merge_templates',
    'write',
    'Merge multiple DocuSeal templates into one. Requires a DocuSeal Pro plan.',
    {
      template_ids: {
        type: 'array',
        description: 'Template IDs to merge (at least two).',
        items: { type: 'integer' },
      },
      name: { type: 'string', description: 'Name for the merged template.' },
      folder_name: { type: 'string', description: 'Folder for the merged template.' },
      external_id: { type: 'string', description: 'External ID for the merged template.' },
      shared_link: { type: 'boolean', description: 'Allow shared-link submissions.' },
    },
    ['template_ids'],
    async (args, creds) => {
      const body = parseArgs(MergeTemplatesSchema, args);
      return docusealRequest(creds, { method: 'POST', path: '/templates/merge', body });
    },
  ),

  defineTool(
    'update_template',
    'write',
    'Update a DocuSeal template name, folder, roles, or external ID. Archiving is admin-only via archive_template.',
    {
      id: { type: 'integer', description: 'Template ID.' },
      name: { type: 'string', description: 'New template name.' },
      external_id: { type: 'string', description: 'External ID.' },
      folder_name: { type: 'string', description: 'Folder to move the template into.' },
      roles: { type: 'array', description: 'Submitter role names.', items: { type: 'string' } },
    },
    ['id'],
    async (args, creds) => {
      const parsed = parseArgs(UpdateTemplateSchema, args);
      const body = stripId(parsed);
      return docusealRequest(creds, { method: 'PUT', path: `/templates/${parsed.id}`, body });
    },
  ),

  defineTool(
    'update_template_documents',
    'write',
    'Add, replace, or update documents on a DocuSeal template (PDF/DOCX/HTML). Requires a DocuSeal Pro plan.',
    {
      id: { type: 'integer', description: 'Template ID.' },
      documents: {
        type: 'array',
        description: 'Documents to add/replace (file, html, name, position, …).',
        items: { type: 'object' },
      },
      merge: { type: 'boolean', description: 'Merge documents instead of replacing when supported.' },
    },
    ['id', 'documents'],
    async (args, creds) => {
      const parsed = parseArgs(UpdateTemplateDocumentsSchema, args);
      const body = stripId(parsed);
      return docusealRequest(creds, { method: 'PUT', path: `/templates/${parsed.id}/documents`, body });
    },
  ),

  defineTool(
    'archive_template',
    'admin',
    'Archive a DocuSeal template (soft-delete via DELETE). DocuSeal archives templates; this never permanently deletes them. Restore with unarchive_template.',
    { id: { type: 'integer', description: 'Template ID to archive.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'DELETE', path: `/templates/${id}` });
    },
  ),

  defineTool(
    'unarchive_template',
    'admin',
    'Unarchive a DocuSeal template (PUT archived=false). Admin-only restore path after archive_template.',
    { id: { type: 'integer', description: 'Template ID to unarchive.' } },
    ['id'],
    async (args, creds) => {
      const { id } = parseArgs(IdSchema, args);
      return docusealRequest(creds, { method: 'PUT', path: `/templates/${id}`, body: { archived: false } });
    },
  ),
];
