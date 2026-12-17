import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ALL_TIERS, narrowTiers, parseToolTiers } from '../config.js';
import { ALL_TOOL_DEFS, buildToolset, resetToolsets } from '../tools/index.js';
import { ADMIN_TOOLS, READ_TOOLS, TOOL_COUNT, WRITE_TOOLS } from './helpers.js';

const toolTiers = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../tool-tiers.json'), 'utf8'),
) as { tools: Array<{ name: string; tier: string }> };

afterEach(() => {
  resetToolsets();
  delete process.env.DOCUSEAL_TOOL_TIERS;
});

describe('tool tiers', () => {
  it('exposes exactly 24 tools across read/write/admin', () => {
    expect(ALL_TOOL_DEFS).toHaveLength(TOOL_COUNT);
    expect(ALL_TOOL_DEFS.filter((t) => t.tier === 'read')).toHaveLength(READ_TOOLS);
    expect(ALL_TOOL_DEFS.filter((t) => t.tier === 'write')).toHaveLength(WRITE_TOOLS);
    expect(ALL_TOOL_DEFS.filter((t) => t.tier === 'admin')).toHaveLength(ADMIN_TOOLS);
  });

  it('matches tool-tiers.json for every tool', () => {
    const byName = new Map(ALL_TOOL_DEFS.map((d) => [d.tool.name, d.tier]));
    expect(toolTiers.tools).toHaveLength(TOOL_COUNT);
    for (const row of toolTiers.tools) {
      expect(byName.get(row.name)).toBe(row.tier);
    }
  });

  it('sets MCP annotations consistently with tier', () => {
    for (const def of ALL_TOOL_DEFS) {
      const a = def.tool.annotations!;
      switch (def.tier) {
        case 'read':
          expect(a.readOnlyHint).toBe(true);
          expect(a.destructiveHint).toBe(false);
          expect(a.idempotentHint).toBe(true);
          break;
        case 'write':
          expect(a.readOnlyHint).toBe(false);
          expect(a.destructiveHint).toBe(false);
          expect(a.idempotentHint).toBe(false);
          break;
        case 'admin':
          expect(a.readOnlyHint).toBe(false);
          expect(a.destructiveHint).toBe(true);
          expect(a.idempotentHint).toBe(true);
          break;
        default: {
          const _exhaustive: never = def.tier;
          throw new Error(`Unhandled tier ${_exhaustive}`);
        }
      }
      expect(a.openWorldHint).toBe(true);
    }
  });

  it('parseToolTiers defaults to all tiers', () => {
    expect([...parseToolTiers(undefined)].sort()).toEqual([...ALL_TIERS].sort());
    expect([...parseToolTiers('')].sort()).toEqual([...ALL_TIERS].sort());
  });

  it('parseToolTiers rejects separator-only values', () => {
    expect(() => parseToolTiers(',')).toThrow(/contains no tiers/i);
    expect(() => parseToolTiers(', ,')).toThrow(/contains no tiers/i);
  });

  it('narrowTiers never widens', () => {
    const configured = new Set(['read'] as const);
    expect([...narrowTiers(configured, 'read,write,admin')]).toEqual(['read']);
    expect([...narrowTiers(configured, undefined)]).toEqual(['read']);
    expect([...narrowTiers(configured, '')]).toEqual([]);
  });

  it('buildToolset filters by tier', () => {
    const readOnly = buildToolset(new Set(['read']));
    expect(readOnly.tools).toHaveLength(READ_TOOLS);
    expect(readOnly.tools.every((t) => !t.name.startsWith('create_') && !t.name.startsWith('archive_'))).toBe(
      true,
    );
  });
});
