import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import Ajv from 'ajv/dist/2020';
import {
  FILTER_SPEC_VERSION,
  createPredicate,
  isFilterActive,
  listOperators,
  validateFilter,
} from '../..';
import { DATE_TIME_PATTERN, DAY_PATTERN, TIME_PATTERN } from '../validateFilter';

const SPEC = join(__dirname, '../../../../../spec');
const readJson = (...path: string[]) => JSON.parse(readFileSync(join(SPEC, ...path), 'utf-8'));
const fixtures = (kind: 'valid' | 'invalid') =>
  readdirSync(join(SPEC, 'fixtures', kind)).map(
    (file) => [file, readJson('fixtures', kind, file)] as const
  );

const schema = readJson('filter-json-v1.schema.json');
// `strictTypes` / `strictRequired` only police how the schema is written, not what it accepts.
const matchesSchema = new Ajv({ strictTypes: false, strictRequired: false }).compile(schema);

const leaf = (operator: string, value: unknown, more: object = {}) => ({
  type: 'filter',
  field: 'x',
  operator,
  value,
  ...more,
});

describe('the shared fixtures', () => {
  it('has at least 30', () => {
    expect(fixtures('valid').length + fixtures('invalid').length).toBeGreaterThanOrEqual(30);
  });

  it.each(fixtures('valid'))('valid/%s passes the schema and validateFilter', (_file, json) => {
    expect(matchesSchema(json)).toBe(true);
    const result = validateFilter(json);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    // The result is valid itself, and stays the same when it is read again.
    expect(matchesSchema(result.value)).toBe(true);
    expect(validateFilter(result.value).value).toEqual(result.value);
  });

  it.each(fixtures('invalid'))('invalid/%s fails both', (_file, json) => {
    expect(matchesSchema(json)).toBe(false);
    const result = validateFilter(json);
    expect(result.ok).toBe(false);
    expect(result.value).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('agreement with the schema', () => {
  it('uses the same patterns', () => {
    expect(schema.$defs.day.pattern).toBe(DAY_PATTERN.source);
    expect(schema.$defs.dateTime.pattern).toBe(DATE_TIME_PATTERN.source);
    expect(schema.$defs.time.pattern).toBe(TIME_PATTERN.source);
  });

  it('gives the same answer for every operator with every kind of value', () => {
    const scalars = [
      '',
      'a',
      '2026-01-01',
      '2026-02-30',
      '2026-01-01T10:00Z',
      '2026-02-30T10:00',
      '09:00',
      0,
      1.5,
      true,
      null,
    ];
    const values = [
      ...scalars,
      ...scalars.flatMap((a) => scalars.map((b) => [a, b])),
      [],
      [1],
      [1, 2, 3],
      {},
      [[1, 2], 3],
    ];
    const operators = [...listOperators().map((o) => o.key), 'custom'];
    expect(operators).toHaveLength(16);
    for (const operator of operators) {
      for (const value of values) {
        const json = leaf(operator, value);
        expect(validateFilter(json).ok, JSON.stringify(json)).toBe(matchesSchema(json));
      }
    }
  });

  it('accepts exactly the days that exist', () => {
    for (const year of [1900, 2000, 2026, 2028]) {
      for (let month = 0; month <= 13; month++) {
        for (let day = 0; day <= 32; day++) {
          const d = new Date(Date.UTC(year, month - 1, day));
          const exists = month >= 1 && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
          const text = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          expect(DAY_PATTERN.test(text), text).toBe(exists);
          expect(DATE_TIME_PATTERN.test(`${text}T10:00`), text).toBe(exists);
        }
      }
    }
  });
});

describe('validateFilter', () => {
  it('exports the version', () => {
    expect(FILTER_SPEC_VERSION).toBe(1);
  });

  it('unwraps the envelope, renames columnId and drops what has no meaning', () => {
    const result = validateFilter({
      version: 1,
      filter: {
        type: 'or',
        not: false,
        children: [
          {
            type: 'filter',
            columnId: 'city',
            operator: 'equals',
            value: 'Izmir',
            caseSensitive: true,
          },
          leaf('is-empty', 'left over'),
          { type: 'and', not: true, children: [] },
        ],
      },
    });
    expect(result).toEqual({
      ok: true,
      errors: [],
      value: {
        type: 'or',
        children: [
          {
            type: 'filter',
            field: 'city',
            operator: 'equals',
            value: 'Izmir',
            caseSensitive: true,
          },
          leaf('is-empty', null),
          { type: 'and', not: true, children: [] },
        ],
      },
    });
  });

  it('reads the number GridForge saves for starts-with as text', () => {
    const old = { type: 'filter', columnId: 'age', operator: 'starts-with', value: 5 };
    expect(validateFilter(old).value).toEqual({
      type: 'filter',
      field: 'age',
      operator: 'starts-with',
      value: '5',
    });
  });

  it('accepts no built-in condition that the engine would skip', () => {
    for (const { key } of listOperators()) {
      for (const value of ['', [null, null], ['', ''], ['2026-01-01', ''], null]) {
        const result = validateFilter(leaf(key, value));
        if (result.ok)
          expect(isFilterActive(result.value, { fields: [] }), `${key} ${value}`).toBe(true);
      }
    }
  });

  it('does not change its input', () => {
    const json = Object.freeze({ type: 'filter', columnId: 'a', operator: 'gt', value: 1 });
    expect(validateFilter(json).value).not.toBe(json);
  });

  it('returns a tree that can be evaluated', () => {
    const result = validateFilter(
      JSON.parse(
        '{"type":"and","children":[{"type":"filter","columnId":"n","operator":"gt","value":2}]}'
      )
    );
    if (!result.ok) throw new Error('expected a valid filter');
    const test = createPredicate(result.value, {
      fields: [{ name: 'n', label: 'N', type: 'number' }],
    });
    expect([test({ n: 1 }), test({ n: 3 })]).toEqual([false, true]);
  });

  it('reports every problem with its place', () => {
    const { errors } = validateFilter({
      version: 1,
      filter: {
        type: 'and',
        'a/b': 1,
        children: [
          leaf('gt', '5'),
          { type: 'or', children: [{ type: 'filter', operator: 'equals' }] },
        ],
      },
    });
    expect(errors.map((e) => e.path)).toEqual([
      '/filter/a~1b',
      '/filter/children/0/value',
      '/filter/children/1/children/0/field',
      '/filter/children/1/children/0/value',
    ]);
    expect(errors[1].message).toBe('"gt" needs a number.');
  });

  it('refuses a date that does not exist, for every operator that takes a date', () => {
    for (const value of ['2026-02-30', '2026-13-01', '2026-02-29T10:00', '2026-01-01T25:00Z']) {
      for (const operator of ['equals', 'not-equals']) {
        const fields = [{ name: leaf(operator, value).field, type: 'date' }] as const;
        expect(matchesSchema(leaf(operator, value)), `${operator} ${value}`).toBe(true);
        expect(validateFilter(leaf(operator, value)).ok, `${operator} ${value}`).toBe(true);
        const checked = validateFilter(leaf(operator, value), { fields });
        expect(checked.errors.map((e) => e.path)).toEqual(['/value']);
      }
      for (const operator of ['before', 'after']) {
        const json = leaf(operator, value);
        expect(matchesSchema(json), `${operator} ${value}`).toBe(false);
        expect(validateFilter(json).errors.map((e) => e.path)).toEqual(['/value']);
      }
      expect(validateFilter(leaf('between', ['2026-01-01', value])).ok).toBe(false);
    }
    // Text that only looks a little like a date stays text.
    for (const value of ['2026-02-30 draft', '12026-02-30', '2026-02-3', '90:00', '2/30/2026']) {
      const json = leaf('equals', value);
      expect(matchesSchema(json), value).toBe(true);
      expect(validateFilter(json).ok, value).toBe(true);
    }
  });

  it('answers instead of throwing for values that are not JSON', () => {
    for (const value of [undefined, NaN, () => 1, new Date(), Symbol('x')]) {
      expect(validateFilter(value).ok).toBe(false);
      expect(validateFilter(leaf('gt', value)).ok).toBe(false);
    }
  });

  it('answers instead of throwing for a value that cannot be turned into text', () => {
    let deep: unknown = [];
    for (let i = 0; i < 100_000; i++) deep = [deep];
    const values = [{ toString: 1 }, deep];
    for (const operator of [...listOperators().map((o) => o.key), 'custom']) {
      for (const value of values) {
        const result = validateFilter(leaf(operator, value));
        if (operator === 'is-empty' || operator === 'is-not-empty') {
          expect(result.ok, operator).toBe(true); // Their value is ignored.
        } else {
          expect(
            result.errors.map((e) => e.path),
            operator
          ).toEqual(['/value']);
        }
      }
    }
  });

  it('names the missing type, or the missing half of an envelope', () => {
    const paths = (json: unknown) => validateFilter(json).errors.map((e) => e.path);
    expect(paths({ children: [] })).toEqual(['/type']);
    expect(paths({})).toEqual(['/type']);
    expect(paths({ version: 1 })).toEqual(['/filter']);
    expect(paths({ filter: leaf('gt', 1) })).toEqual(['/version']);
  });

  it('refuses a tree nested too deep instead of overflowing the stack', () => {
    const nest = (levels: number) => {
      let tree: unknown = leaf('gt', 1);
      for (let i = 0; i < levels; i++) tree = { type: 'and', children: [tree] };
      return validateFilter(tree);
    };
    expect(nest(100).ok).toBe(true);
    expect(nest(101).errors[0].message).toBe('Groups are nested more than 100 deep.');
    expect(nest(100_000).ok).toBe(false);
  });
});

it('refuses a date that does not exist only on a date field', () => {
  const fields = [
    { name: 'joined', type: 'date' },
    { name: 'code', type: 'text' },
  ] as const;
  const equals = (field: string) => ({
    type: 'filter',
    field,
    operator: 'equals',
    value: '2026-02-30',
  });

  expect(validateFilter(equals('joined'), { fields }).ok).toBe(false);
  expect(validateFilter(equals('code'), { fields }).ok).toBe(true);
  expect(validateFilter(equals('joined')).ok).toBe(true);
});

describe('validateFilter: an operator that does not fit its field', () => {
  const fields = [
    { name: 'name', type: 'text' },
    { name: 'joined', type: 'date' },
  ] as const;
  const check = (field: string, operator: string, value: unknown) =>
    validateFilter({ type: 'filter', field, operator, value }, { fields }).errors;

  it.each([
    ['name', 'before', '2026-01-15', 'text'],
    ['name', 'after', '09:15', 'text'],
    ['name', 'between', ['2026-01-15', '2026-01-16'], 'text'],
    ['joined', 'contains', '2026', 'date'],
    ['joined', 'starts-with', '2026', 'date'],
    ['joined', 'gt', 5, 'date'],
    ['joined', 'gte', 5, 'date'],
    ['joined', 'lt', 5, 'date'],
    ['joined', 'lte', 5, 'date'],
    ['joined', 'between', [1, 10], 'date'],
  ])('refuses %s %s', (field, operator, value, type) => {
    expect(check(field, operator, value)).toEqual([
      { path: '/operator', message: `"${operator}" does not fit a ${type} field.` },
    ]);
  });

  it('accepts a between of numbers on a text field and date checks on a date field', () => {
    expect(check('name', 'between', [1, 10])).toEqual([]);
    expect(check('joined', 'before', '2026-01-15')).toEqual([]);
  });

  it('accepts them without the field types', () => {
    const json = { type: 'filter', field: 'name', operator: 'before', value: '2026-01-15' };
    expect(validateFilter(json).ok).toBe(true);
  });
});

describe('validateFilter: a value of only whitespace', () => {
  const result = (operator: string, type: 'number' | 'date' | 'boolean' | 'text' | 'select') =>
    validateFilter(
      { type: 'filter', field: 'v', operator, value: '  ' },
      { fields: [{ name: 'v', type }] }
    );

  it.each(['equals', 'not-equals'])('is a wrong value of %s on number, date and yes/no', (op) => {
    for (const type of ['number', 'date', 'boolean'] as const) {
      expect(result(op, type)).toMatchObject({
        ok: false,
        errors: [{ path: '/value', message: `"${op}" needs a value on a ${type} field.` }],
      });
    }
    for (const type of ['text', 'select'] as const) expect(result(op, type).ok).toBe(true);
  });
});
