import { describe, expect, it } from 'vitest';
import { hashFlag, matchesFlag, normalizeAnswer } from './flags.ts';
import { roomSchema } from './room-schema.ts';

describe('flags', () => {
  it('normalise selon le mode', () => {
    expect(normalizeAnswer('  ABC ', 'trim')).toBe('ABC');
    expect(normalizeAnswer('  ABC ', 'trim_lower')).toBe('abc');
    expect(normalizeAnswer('  ABC ', 'none')).toBe('  ABC ');
  });

  it('valide un flag statique haché, insensible aux espaces', () => {
    const salt = 'sel-de-test-1234';
    const flag = {
      kind: 'static',
      salt,
      valueHash: hashFlag('MJH{ok}', salt, 'trim'),
      pattern: null,
      normalize: 'trim' as const,
    };
    expect(matchesFlag('  MJH{ok}\n', flag)).toBe(true);
    expect(matchesFlag('MJH{OK}', flag)).toBe(false);
  });

  it('valide un flag regex', () => {
    const flag = { kind: 'regex', valueHash: null, salt: null, pattern: '^(path\\.)?resolve$', normalize: 'trim_lower' as const };
    expect(matchesFlag('Path.Resolve', flag)).toBe(true);
    expect(matchesFlag('fs.readFile', flag)).toBe(false);
  });
});

describe('roomSchema', () => {
  const base = {
    slug: 'ma-room',
    title: 'T',
    summary: 'S',
    domain: 'recon',
    mode: 'guided',
    difficulty: 1,
    estimated_min: 10,
    brief: 'brief.md',
    tools: ['artifacts'],
  };

  it('refuse une tâche à réponse sans flag réel', () => {
    const res = roomSchema.safeParse({
      ...base,
      tasks: [{ key: 'a', title: 'A', body: 'a.md', answer_type: 'text', flags: [] }],
    });
    expect(res.success).toBe(false);
  });

  it('refuse un leurre sans feedback pédagogique', () => {
    const res = roomSchema.safeParse({
      ...base,
      tasks: [
        {
          key: 'a',
          title: 'A',
          body: 'a.md',
          answer_type: 'text',
          flags: [
            { kind: 'regex', pattern: '^x$' },
            { kind: 'regex', pattern: '^y$', decoy: true },
          ],
        },
      ],
    });
    expect(res.success).toBe(false);
  });

  it('accepte une room valide', () => {
    const res = roomSchema.safeParse({
      ...base,
      tasks: [{ key: 'a', title: 'A', body: 'a.md', answer_type: 'text', flags: [{ kind: 'regex', pattern: '^x$' }] }],
    });
    expect(res.success).toBe(true);
  });
});
