/**
 * Zod helpers for tool argument validation.
 * Failures become ArgumentError (never reach DocuSeal).
 */
import { z, type ZodTypeAny } from 'zod';
import { ArgumentError } from '../types.js';
import type { ToolArgs } from './types.js';

const JsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValue), z.record(JsonValue)]),
);

/** Arbitrary JSON object with a hard key/depth budget via JSON size. */
export const JsonObjectSchema = z.record(JsonValue).superRefine((obj, ctx) => {
  const size = JSON.stringify(obj).length;
  if (size > 512_000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'JSON object is too large.' });
  }
});

export const JsonArraySchema = z.array(JsonValue).superRefine((arr, ctx) => {
  const size = JSON.stringify(arr).length;
  if (size > 512_000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'JSON array is too large.' });
  }
});

/** Non-empty JSON array with the same size budget as JsonArraySchema. */
export const NonEmptyJsonArraySchema = z.array(JsonValue).min(1).superRefine((arr, ctx) => {
  const size = JSON.stringify(arr).length;
  if (size > 512_000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'JSON array is too large.' });
  }
});

export function parseArgs<T extends ZodTypeAny>(schema: T, args: ToolArgs): z.infer<T> {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path?.length ? issue.path.join('.') : 'arguments';
    throw new ArgumentError(`${path}: ${issue?.message ?? 'invalid'}`);
  }
  return result.data;
}

export function optionalQuery(params: Record<string, string | number | boolean | undefined | null>) {
  return params;
}
