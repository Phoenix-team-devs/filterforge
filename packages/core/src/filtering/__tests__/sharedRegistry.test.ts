import { describe, it, expect, vi } from 'vitest';

describe('two copies of the package on one page', () => {
  it('share one operator registry', async () => {
    const first = await import('..');
    vi.resetModules();
    const second = await import('..'); // must not throw on the built-ins
    expect(second.defineOperator).not.toBe(first.defineOperator);

    first.defineOperator({
      key: 'is-even',
      label: 'Is even',
      appliesToTypes: ['number'],
      valueInputKind: 'none',
      caseSensitive: false,
      ignoresValue: true,
      isValueEmpty: () => false,
      applies: (value) => Number(value) % 2 === 0,
    });

    const tree = { type: 'filter', field: 'n', operator: 'is-even', value: null } as const;
    expect(second.evaluateFilterExpression(tree, {}, () => 3)).toBe(false);
    expect(second.evaluateFilterExpression(tree, {}, () => 4)).toBe(true);
    expect(second.listOperators()).toHaveLength(16);
    expect(() => second.defineOperator(first.getOperatorDefinition('is-even')!)).toThrow(
      '[FilterForge] defineOperator: operator key "is-even" is already registered'
    );
  });
});
