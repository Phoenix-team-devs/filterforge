import { describe, it, expect } from 'vitest';
import {
  evaluateFilterExpression,
  isFilterActive as activeWithFields,
  isFilterExpressionEqual,
  type FilterExpression,
  type FilterLeaf,
} from '..';

/** With no fields, no condition is skipped for its field. */
const isFilterActive = (tree: FilterExpression) => activeWithFields(tree, { fields: [] });

const city = (value: string): FilterLeaf => ({
  type: 'filter',
  field: 'city',
  operator: 'equals',
  value,
});
const age = (value: number | null): FilterLeaf => ({
  type: 'filter',
  field: 'age',
  operator: 'gt',
  value,
});
const row: Record<string, unknown> = { city: 'Izmir', age: 30 };
const matches = (tree: FilterExpression) => evaluateFilterExpression(tree, row, (f) => row[f]);

describe('not on groups', () => {
  it.each([
    ['and', 'Izmir', 20, false], // both true
    ['and', 'Izmir', 40, true],
    ['and', 'Rome', 40, true],
    ['or', 'Izmir', 40, false],
    ['or', 'Rome', 40, true], // both false
  ] as const)('%s with city %s and age > %d gives %s', (type, c, a, expected) => {
    expect(matches({ type, not: true, children: [city(c), age(a)] })).toBe(expected);
    expect(matches({ type, not: false, children: [city(c), age(a)] })).toBe(!expected);
  });

  it('works on a nested group and cancels out when doubled', () => {
    const inner: FilterExpression = { type: 'or', not: true, children: [city('Rome')] };
    expect(matches({ type: 'and', children: [age(20), inner] })).toBe(true);
    expect(matches({ type: 'and', not: true, children: [inner] })).toBe(false);
  });

  it('matches every row while nothing inside has a value', () => {
    const unknown: FilterLeaf = { ...city('x'), operator: 'no-such-operator' };
    for (const children of [
      [],
      [city('')],
      [age(null)],
      [unknown],
      [{ type: 'or', children: [] }],
    ]) {
      const tree = { type: 'and', not: true, children } as FilterExpression;
      expect(matches(tree)).toBe(true);
      expect(isFilterActive(tree)).toBe(false);
    }
  });

  it('ignores unfinished conditions next to finished ones, at any depth', () => {
    expect(matches({ type: 'or', not: true, children: [city('Rome'), city('')] })).toBe(true);
    expect(matches({ type: 'and', not: true, children: [city('Izmir'), age(null)] })).toBe(false);
    const nested: FilterExpression = { type: 'and', children: [city('Izmir'), age(null)] };
    expect(matches({ type: 'or', not: true, children: [nested] })).toBe(false);
  });

  it('is part of equality, and false equals absent', () => {
    const tree = (not?: boolean): FilterExpression => ({ type: 'and', not, children: [age(1)] });
    expect(isFilterExpressionEqual(tree(true), tree())).toBe(false);
    expect(isFilterExpressionEqual(tree(true), tree(true))).toBe(true);
    expect(isFilterExpressionEqual(tree(false), tree())).toBe(true);
  });
});
