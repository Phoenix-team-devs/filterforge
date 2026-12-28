/**
 * Unit tests for built-in operator definitions — exercise each
 * built-in's `applies` predicate + `isValueEmpty` + `ignoresValue` field
 * directly through the public registry (no UI).
 */
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { getOperatorDefinition, listOperators } from '../operatorRegistry';
// Side-effect import — registers the v1 built-ins.
import '../builtins';

function call(key: string, cellValue: unknown, leafValue: unknown, caseSensitive = false): boolean {
  const def = getOperatorDefinition(key);
  expect(def, `built-in '${key}' missing`).toBeDefined();
  return def!.applies(cellValue, leafValue as never, { caseSensitive });
}

function isEmpty(key: string, leafValue: unknown): boolean {
  const def = getOperatorDefinition(key);
  expect(def).toBeDefined();
  return def!.isValueEmpty(leafValue as never);
}

describe('built-in operators — text axis (case-sensitive aware)', () => {
  it('contains: applies + isValueEmpty', () => {
    expect(call('contains', 'foobar', 'oob')).toBe(true);
    expect(call('contains', 'foobar', 'zzz')).toBe(false);
    expect(call('contains', 'FOO', 'foo')).toBe(true); // case-insensitive default
    expect(call('contains', 'FOO', 'foo', true)).toBe(false); // case-sensitive
    expect(isEmpty('contains', '')).toBe(true);
    expect(isEmpty('contains', 'x')).toBe(false);
    expect(isEmpty('contains', null)).toBe(true);
  });

  it('not-contains: applies + isValueEmpty', () => {
    expect(call('not-contains', 'foobar', 'zzz')).toBe(true);
    expect(call('not-contains', 'foobar', 'oo')).toBe(false);
    expect(isEmpty('not-contains', '')).toBe(true);
  });

  it('starts-with: applies + isValueEmpty', () => {
    expect(call('starts-with', 'foobar', 'foo')).toBe(true);
    expect(call('starts-with', 'foobar', 'bar')).toBe(false);
    expect(isEmpty('starts-with', '')).toBe(true);
  });

  it('starts-with (number axis): String(cellValue) prefix-match — positive integers', () => {
    expect(call('starts-with', 25, '2')).toBe(true);
    expect(call('starts-with', 25, '25')).toBe(true);
    expect(call('starts-with', 25, '5')).toBe(false);
    expect(call('starts-with', 250, '25')).toBe(true);
    expect(call('starts-with', 25, '250')).toBe(false);
  });

  it('starts-with (number axis): negative-number predictability', () => {
    // Typing `5` does NOT match `-5`. User must type `-5`.
    expect(call('starts-with', -5, '5')).toBe(false);
    expect(call('starts-with', -5, '-5')).toBe(true);
    expect(call('starts-with', -5, '-')).toBe(true);
  });

  it('starts-with (number axis): decimal prefix-match', () => {
    expect(call('starts-with', 1.5, '1')).toBe(true);
    expect(call('starts-with', 1.5, '1.')).toBe(true);
    expect(call('starts-with', 1.5, '1.5')).toBe(true);
    expect(call('starts-with', 1.5, '2')).toBe(false);
  });

  it('starts-with (number axis): NaN cell rejects', () => {
    expect(call('starts-with', Number.NaN, '1')).toBe(false);
  });

  it('starts-with (number axis): zero edge — `0` matches `0`, `0.5`; `1` does NOT match `0`', () => {
    // `String(0).startsWith('0')` is true; `String(1).startsWith('0')` is false.
    expect(call('starts-with', 0, '0')).toBe(true);
    expect(call('starts-with', 0.5, '0')).toBe(true);
    expect(call('starts-with', 0, '')).toBe(true);
    expect(call('starts-with', 1, '0')).toBe(false);
    expect(call('starts-with', 10, '0')).toBe(false);
  });

  it('starts-with: empty needle still matches (across axes)', () => {
    // Preserved for text, number and a direct call on a Date — the "filter-not-yet-typed" affordance.
    expect(call('starts-with', 'anything', '')).toBe(true);
    expect(call('starts-with', 25, '')).toBe(true);
    expect(call('starts-with', new Date(2026, 0, 15), '')).toBe(true);
  });

  it('starts-with: appliesToTypes does NOT include date, boolean or universal', () => {
    // Text and number only.
    // The strict `toEqual` in the axis-hints registry table already locks
    // the array shape; this assertion makes the exclusion explicit so a
    // future widening to boolean / universal trips a clear test failure
    // (e.g., before discovering a scope expansion is required).
    const def = getOperatorDefinition('starts-with');
    expect(def).toBeDefined();
    expect(def!.appliesToTypes).not.toContain('date');
    expect(def!.appliesToTypes).not.toContain('boolean');
    expect(def!.appliesToTypes).not.toContain('universal');
  });

  it('ends-with: applies + isValueEmpty', () => {
    expect(call('ends-with', 'foobar', 'bar')).toBe(true);
    expect(call('ends-with', 'foobar', 'foo')).toBe(false);
    expect(isEmpty('ends-with', '')).toBe(true);
  });
});

describe('built-in operators — shared equality (text/number/date/boolean)', () => {
  it('equals (text): case-aware', () => {
    expect(call('equals', 'foo', 'foo')).toBe(true);
    expect(call('equals', 'FOO', 'foo')).toBe(true);
    expect(call('equals', 'FOO', 'foo', true)).toBe(false);
  });

  it('equals (number): NaN rejects', () => {
    expect(call('equals', 42, 42)).toBe(true);
    expect(call('equals', 41, 42)).toBe(false);
    expect(call('equals', Number.NaN, 42)).toBe(false);
  });

  it('equals (boolean): an empty or blank string is no value', () => {
    for (const cell of ['', '  ']) {
      expect(call('equals', cell, false)).toBe(false);
      expect(call('equals', cell, true)).toBe(false);
      expect(call('not-equals', cell, false)).toBe(true);
    }
  });

  it('equals (boolean): truthy/falsy coercion of strings', () => {
    expect(call('equals', true, true)).toBe(true);
    expect(call('equals', false, false)).toBe(true);
    expect(call('equals', 'true', true)).toBe(true);
    expect(call('equals', 'false', false)).toBe(true);
    expect(call('equals', 0, false)).toBe(true);
    expect(call('equals', 1, true)).toBe(true);
    expect(call('equals', null, true)).toBe(false);
  });

  it('not-equals is the negation of equals', () => {
    expect(call('not-equals', 41, 42)).toBe(true);
    expect(call('not-equals', 42, 42)).toBe(false);
  });

  it('equals isValueEmpty: handles boolean / NaN / empty', () => {
    expect(isEmpty('equals', true)).toBe(false);
    expect(isEmpty('equals', false)).toBe(false);
    expect(isEmpty('equals', Number.NaN)).toBe(true);
    expect(isEmpty('equals', '')).toBe(true);
    expect(isEmpty('equals', null)).toBe(true);
  });
});

describe('built-in operators — number axis', () => {
  it('gt / gte / lt / lte: applies', () => {
    expect(call('gt', 11, 10)).toBe(true);
    expect(call('gt', 10, 10)).toBe(false);
    expect(call('gte', 10, 10)).toBe(true);
    expect(call('gte', 9, 10)).toBe(false);
    expect(call('lt', 9, 10)).toBe(true);
    expect(call('lt', 10, 10)).toBe(false);
    expect(call('lte', 10, 10)).toBe(true);
    expect(call('lte', 11, 10)).toBe(false);
  });

  it('numeric operators reject NaN', () => {
    expect(call('gt', Number.NaN, 10)).toBe(false);
    expect(call('gt', 10, Number.NaN)).toBe(false);
  });

  it('between (number): inclusive both ends; order canonicalized', () => {
    expect(call('between', 50, [10, 100])).toBe(true);
    expect(call('between', 10, [10, 100])).toBe(true);
    expect(call('between', 100, [10, 100])).toBe(true);
    expect(call('between', 9, [10, 100])).toBe(false);
    expect(call('between', 101, [10, 100])).toBe(false);
    expect(call('between', 50, [100, 10])).toBe(true); // swapped
  });

  it('between (date): ISO strings', () => {
    expect(call('between', '2026-01-15', ['2026-01-01', '2026-01-31'])).toBe(true);
    expect(call('between', '2026-02-01', ['2026-01-01', '2026-01-31'])).toBe(false);
  });

  it('between isValueEmpty: one-side-null counts as empty', () => {
    expect(isEmpty('between', [10, null])).toBe(true);
    expect(isEmpty('between', [null, 100])).toBe(true);
    expect(isEmpty('between', [10, 100])).toBe(false);
  });
});

describe('built-in operators — date axis', () => {
  it('before / after: applies', () => {
    expect(call('before', '2026-01-01', '2026-02-01')).toBe(true);
    expect(call('before', '2026-02-01', '2026-01-01')).toBe(false);
    expect(call('after', '2026-02-01', '2026-01-01')).toBe(true);
    expect(call('after', '2026-01-01', '2026-02-01')).toBe(false);
  });

  it('before / after: reject unparseable date inputs', () => {
    expect(call('before', 'not-a-date', '2026-02-01')).toBe(false);
    expect(call('after', 'not-a-date', '2026-02-01')).toBe(false);
  });

  it('before / after isValueEmpty: null / empty string + invalid Date', () => {
    expect(isEmpty('before', null)).toBe(true);
    expect(isEmpty('before', '')).toBe(true);
    expect(isEmpty('before', new Date('not-a-date'))).toBe(true);
    expect(isEmpty('after', '2026-01-01')).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* toComparableDateMs engine fix — bare time-string branch             */
/*                                                                     */
/* Tested indirectly through `before` / `after` / `equals` / `between` */
/* applied to bare 'HH:mm' / 'HH:mm:ss' strings. Pre-fix: every such   */
/* comparison returned false (NaN === NaN; NaN < NaN both false) which */
/* silently no-op'd every time-axis filter.                            */
/* ------------------------------------------------------------------ */
describe('built-in operators — toComparableDateMs (bare time-string branch)', () => {
  it("'14:30' < '15:00' — time-string ordering (before)", () => {
    // Pre-fix: returned false for every row (NaN-vs-NaN).
    expect(call('before', '14:30', '15:00')).toBe(true);
    expect(call('before', '15:00', '14:30')).toBe(false);
  });

  it("'14:30' === '14:30' — time-string equality", () => {
    // Pre-fix: returned false (NaN === NaN is false).
    expect(call('equals', '14:30', '14:30')).toBe(true);
  });

  it("'90:00' is not a time of day — equality falls back to text without a field format", () => {
    expect(call('equals', '90:00', '90:00')).toBe(true);
    expect(call('not-equals', '45:00', '45:00')).toBe(false);
    expect(call('equals', '90:00', '09:15')).toBe(false);
    expect(call('equals', '09:15', '90:00')).toBe(false);
  });

  it("'14:30' vs '14:30:00' — optional seconds normalize to equal (toComparableDateMs)", () => {
    // The optional :ss group treats absent and ':00' as identical at the
    // `toComparableDateMs` level. Verified through `between` whose date-pair
    // path goes through `toComparableDateMs` for both bounds and the cell.
    // A degenerate range [t, t] is inclusive at the equality point.
    expect(call('between', '14:30', ['14:30:00', '14:30:00'])).toBe(true);
    expect(call('between', '14:30:00', ['14:30', '14:30'])).toBe(true);
  });

  it("'1:30' (single-digit hour) falls through to Date.parse (not a bare-time match)", () => {
    // The regex requires two-digit zero-padding, so '1:30' is NOT a bare-time
    // match. It falls through to Date.parse — which returns NaN. The
    // ordering comparison should therefore return false (rejected
    // unparseable input), NOT incidentally match the regex path.
    // (Note: `equals` has a text-fallback that does string-equality, so this
    // particular non-padded string would still text-match itself — the
    // regression we care about here is that the bare-time regex did NOT
    // accidentally match a single-digit-hour shape.)
    expect(call('before', '1:30', '15:00')).toBe(false);
    expect(call('after', '1:30', '15:00')).toBe(false);
  });

  it("'14:30Z' (with timezone suffix) does NOT match bare-time regex; falls through to Date.parse", () => {
    // The bare-time regex is strict ^(\d{2}):(\d{2})(:(\d{2}))?$ — anchored
    // and exclusive of any suffix. '14:30Z' must therefore fall through to
    // Date.parse. Ordering against a bare-time leaf produces no false
    // positive (Date.parse returns NaN for '14:30Z' in jsdom/node).
    expect(call('before', '14:30Z', '15:00')).toBe(false);
    expect(call('after', '14:30Z', '13:00')).toBe(false);
  });

  it("'25:30' (out-of-bounds hour) → NaN through bare-time branch → no ordering match", () => {
    // The bare-time branch returns NaN for out-of-bounds inputs. Ordering
    // operators reject NaN-on-either-side.
    expect(call('before', '25:30', '15:00')).toBe(false);
    expect(call('after', '25:30', '15:00')).toBe(false);
  });

  it("'14:99' (out-of-bounds minute) → NaN through bare-time branch → no ordering match", () => {
    expect(call('before', '14:99', '15:00')).toBe(false);
    expect(call('after', '14:99', '15:00')).toBe(false);
  });

  it("ISO 'YYYY-MM-DD' regression: unchanged behavior (still resolves via Date.parse)", () => {
    expect(call('before', '2026-01-01', '2026-02-01')).toBe(true);
    expect(call('after', '2026-02-01', '2026-01-01')).toBe(true);
    expect(call('equals', '2026-01-01', '2026-01-01')).toBe(true);
  });

  it('full ISO 8601 regression: unchanged behavior', () => {
    // Both inputs are full-ISO datetimes with timezone — must continue to
    // parse via Date.parse and compare on absolute ms.
    expect(call('before', '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z')).toBe(true);
    expect(call('after', '2026-01-01T11:00:00Z', '2026-01-01T10:00:00Z')).toBe(true);
  });

  it('Date instance regression: unchanged behavior', () => {
    const a = new Date(2026, 0, 1);
    const b = new Date(2026, 1, 1);
    expect(call('before', a, b)).toBe(true);
    expect(call('after', b, a)).toBe(true);
  });

  it("mixed inputs: ISO 'YYYY-MM-DD' vs 'HH:mm' do not falsely become equal", () => {
    // Even though both axes resolve to ms, they target very different ms
    // values (date is anchored at calendar midnight; time is anchored at
    // 1970-01-01). The comparison must be well-defined (no crash, no NaN)
    // and the two values must NOT compare equal.
    expect(call('equals', '2026-05-25', '14:30')).toBe(false);
    // Ordering must also be well-defined: '14:30' on 1970-01-01 is many
    // years before any 2026-* date, so before('14:30','2026-05-25') === true.
    expect(call('before', '14:30', '2026-05-25')).toBe(true);
  });

  it('between with bare-time inputs: end-to-end works', () => {
    // before-fix: every match returned false. With the new branch the
    // range operator now resolves real ms values.
    expect(call('between', '12:30', ['09:00', '17:00'])).toBe(true);
    expect(call('between', '08:00', ['09:00', '17:00'])).toBe(false);
    expect(call('between', '17:30', ['09:00', '17:00'])).toBe(false);
  });
});

describe('built-in operators — universal empty-axis', () => {
  it('is-empty: matches null/undefined/empty string/NaN/invalid Date', () => {
    expect(call('is-empty', null, null)).toBe(true);
    expect(call('is-empty', undefined, null)).toBe(true);
    expect(call('is-empty', '', null)).toBe(true);
    expect(call('is-empty', Number.NaN, null)).toBe(true);
    expect(call('is-empty', new Date('not-a-date'), null)).toBe(true);
    expect(call('is-empty', 'something', null)).toBe(false);
    expect(call('is-empty', 0, null)).toBe(false);
    expect(call('is-empty', false, null)).toBe(false);
  });

  it('is-not-empty: symmetric to is-empty', () => {
    expect(call('is-not-empty', 'x', null)).toBe(true);
    expect(call('is-not-empty', null, null)).toBe(false);
    expect(call('is-not-empty', '', null)).toBe(false);
  });

  it('empty-axis operators have ignoresValue: true and isValueEmpty returns false', () => {
    for (const key of ['is-empty', 'is-not-empty']) {
      const def = getOperatorDefinition(key)!;
      expect(def.ignoresValue).toBe(true);
      // isValueEmpty always returns false → operator always counts as active.
      expect(def.isValueEmpty(null)).toBe(false);
      expect(def.isValueEmpty('anything' as never)).toBe(false);
    }
  });
});

describe('built-in operators — appliesToTypes axis hints', () => {
  // FilterOperator v1 set + value shapes table.
  const expectedAxes: Record<string, readonly string[]> = {
    contains: ['text'],
    'not-contains': ['text'],
    'starts-with': ['text', 'number'],
    'ends-with': ['text'],
    equals: ['text', 'number', 'date', 'boolean'],
    'not-equals': ['text', 'number', 'date', 'boolean'],
    gt: ['number'],
    gte: ['number'],
    lt: ['number'],
    lte: ['number'],
    between: ['number', 'date'],
    before: ['date'],
    after: ['date'],
    'is-empty': ['universal'],
    'is-not-empty': ['universal'],
  };
  for (const [key, axes] of Object.entries(expectedAxes)) {
    it(`'${key}' declares appliesToTypes: ${axes.join(' / ')}`, () => {
      const def = getOperatorDefinition(key);
      expect(def).toBeDefined();
      expect(def!.appliesToTypes).toEqual(axes);
    });
  }
});

describe('built-in operators — case-sensitivity flag wiring', () => {
  it('text operators declare caseSensitive: true (case axis applicable)', () => {
    for (const k of [
      'contains',
      'not-contains',
      'starts-with',
      'ends-with',
      'equals',
      'not-equals',
    ]) {
      expect(getOperatorDefinition(k)!.caseSensitive).toBe(true);
    }
  });

  it('number/date/empty operators declare caseSensitive: false', () => {
    for (const k of [
      'gt',
      'gte',
      'lt',
      'lte',
      'between',
      'before',
      'after',
      'is-empty',
      'is-not-empty',
    ]) {
      expect(getOperatorDefinition(k)!.caseSensitive).toBe(false);
    }
  });
});

describe('built-in operators — valueInputKind hints (UI dispatcher contract)', () => {
  const expectedKind: Record<string, string> = {
    contains: 'text',
    'not-contains': 'text',
    'starts-with': 'text',
    'ends-with': 'text',
    equals: 'text',
    'not-equals': 'text',
    gt: 'number',
    gte: 'number',
    lt: 'number',
    lte: 'number',
    between: 'range-number',
    before: 'date',
    after: 'date',
    'is-empty': 'none',
    'is-not-empty': 'none',
  };
  for (const [k, kind] of Object.entries(expectedKind)) {
    it(`'${k}' declares valueInputKind: '${kind}'`, () => {
      expect(getOperatorDefinition(k)!.valueInputKind).toBe(kind);
    });
  }
});

/* ------------------------------------------------------------------ */
/* Date-axis format-aware coercion                                     */
/*                                                                     */
/* `startsWithOp` + `equalsOp` consume `opts.columnFormat` +         */
/* `opts.defaultLocale` to parse the typed needle against the column's */
/* display format. Fallback path (no format) preserves the            */
/* direct-ISO `startsWith` contract.                                   */
/* ------------------------------------------------------------------ */

function callWithFormat(
  key: string,
  cellValue: unknown,
  leafValue: unknown,
  opts: {
    caseSensitive?: boolean;
    columnFormat?: { type?: string; dateStyle?: string; locale?: string; display?: () => string };
    defaultLocale?: string;
  } = {}
): boolean {
  const def = getOperatorDefinition(key);
  expect(def, `built-in '${key}' missing`).toBeDefined();
  return def!.applies(cellValue, leafValue as never, {
    caseSensitive: opts.caseSensitive ?? false,
    columnFormat: opts.columnFormat as never,
    defaultLocale: opts.defaultLocale,
  });
}

describe('equalsOp — date-axis format-aware coercion (full-format equality)', () => {
  const cellSept19_1994 = new Date(1994, 8, 19);
  const cellSept20_1994 = new Date(1994, 8, 20);
  const usOpts = {
    columnFormat: { type: 'date', dateStyle: 'short' },
    defaultLocale: 'en-US',
  };
  const deOpts = {
    columnFormat: { type: 'date', dateStyle: 'short' },
    defaultLocale: 'de-DE',
  };

  it('full typed "09/19/1994" against US-locale Date(1994-09-19) cell → matches', () => {
    // `equalsOp` parses the leaf string against the column
    // format; full-format equality produces a match.
    expect(callWithFormat('equals', cellSept19_1994, '09/19/1994', usOpts)).toBe(true);
    expect(callWithFormat('equals', cellSept20_1994, '09/19/1994', usOpts)).toBe(false);
  });

  it('full typed "19.09.1994" against DE-locale Date(1994-09-19) cell → matches', () => {
    expect(callWithFormat('equals', cellSept19_1994, '19.09.1994', deOpts)).toBe(true);
    expect(callWithFormat('equals', cellSept20_1994, '19.09.1994', deOpts)).toBe(false);
  });

  it('partial typed "09/19" against equalsOp returns false (no match)', () => {
    // `equalsOp` returns false for partial input.
    // The user must type a complete date in the displayed format.
    expect(callWithFormat('equals', cellSept19_1994, '09/19', usOpts)).toBe(false);
  });

  it('partial typed "09" against equalsOp returns false', () => {
    expect(callWithFormat('equals', cellSept19_1994, '09', usOpts)).toBe(false);
  });
});

describe('equalsOp — date-axis ISO-shape bypass', () => {
  const cellSept19_1994 = new Date(1994, 8, 19);
  const usOpts = {
    columnFormat: { type: 'date', dateStyle: 'short' },
    defaultLocale: 'en-US',
  };

  it('full ISO "1994-09-19" against any-locale grid matches via bypass', () => {
    // ISO bypass with full date matches via equality.
    expect(callWithFormat('equals', cellSept19_1994, '1994-09-19', usOpts)).toBe(true);
  });

  it('partial ISO "1994" against equalsOp returns false (partial under equals)', () => {
    // ISO bypass produces equality only when the bypass
    // string is the full 10-character ISO date. Year-only prefix → false.
    expect(callWithFormat('equals', cellSept19_1994, '1994', usOpts)).toBe(false);
  });

  it('partial ISO "1994-09" against equalsOp returns false', () => {
    expect(callWithFormat('equals', cellSept19_1994, '1994-09', usOpts)).toBe(false);
  });
});

describe.each(['America/New_York', 'Asia/Tokyo', 'Africa/Cairo'])(
  'without a field format, YYYY-MM-DD is the local day in %s',
  (zone) => {
    const original = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = zone;
    });
    afterAll(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });

    // The day before, the first and the last minute of the day, the day after.
    const local = () => [
      new Date(2026, 0, 14, 23, 59),
      new Date(2026, 0, 15),
      new Date(2026, 0, 15, 23, 59),
      new Date(2026, 0, 16),
    ];

    it.each([
      ['Date', (d: Date) => d],
      ['timestamp', (d: Date) => d.getTime()],
      ['ISO string', (d: Date) => d.toISOString()],
    ])('every date operator, on a %s', (_name, store) => {
      const matching = (operator: string, value: unknown) =>
        local().map((d) => call(operator, store(d), value));
      expect(matching('equals', '2026-01-15')).toEqual([false, true, true, false]);
      expect(matching('not-equals', '2026-01-15')).toEqual([true, false, false, true]);
      expect(matching('before', '2026-01-15')).toEqual([true, false, false, false]);
      expect(matching('after', '2026-01-15')).toEqual([false, false, false, true]);
      expect(matching('between', ['2026-01-15', '2026-01-15'])).toEqual([false, true, true, false]);
    });

    it('a date-only cell is its local day, also next to a Date or a time of day', () => {
      expect(call('equals', '2026-01-15', new Date(2026, 0, 15))).toBe(true);
      expect(call('before', '2026-01-15', '2026-01-15T00:01')).toBe(true);
      expect(call('between', '2026-01-15', ['00:00', '00:01'])).toBe(true);
    });

    it('a year or a month starts at local midnight', () => {
      for (const value of ['2026', '2026-01']) {
        expect(call('before', new Date(2025, 11, 31, 23, 59), value)).toBe(true);
        expect(call('before', new Date(2026, 0, 1), value)).toBe(false);
        expect(call('after', new Date(2026, 0, 1, 0, 1), value)).toBe(true);
        expect(call('after', new Date(2026, 0, 1), value)).toBe(false);
        expect(call('equals', value, '2026-01-01')).toBe(true);
      }
    });
  }
);

/* ------------------------------------------------------------------ */
/* Local-calendar-day date-axis coercion       */
/*                                                                     */
/* Before the fix, `equalsOp` (format-aware date branch) coerced the   */
/* cell `Date` to its UTC calendar day. When the cell `Date`'s LOCAL day */
/* differs from its UTC day (any non-UTC host zone, for picker/edit-   */
/* committed local-midnight or local-afternoon Dates), the haystack    */
/* shifted ±1 day and the row was silently dropped from the result.    */
/*                                                                     */
/* The suite also runs in other zones, for example:                    */
/*   TZ=Asia/Tokyo         npx vitest run <this file>   (UTC+9, -1 drift)
/*   TZ=America/Los_Angeles npx vitest run <this file>  (UTC-8, +1 drift)
/* The fix makes the operator match the LOCAL calendar day in EVERY    */
/* zone, so every assertion below is green under both injected zones   */
/* AND the host's native zone. The drift-NEGATIVE assertions (e.g.     */
/* "NOT 2026-01-14") demonstrate the bug precisely under the zone that */
/* would have drifted; they remain correct (vacuously true under the   */
/* fix) in any zone.                                                   */
/*                                                                     */
/* EDITED/picked fixtures use the LOCAL constructor                    */
/* `new Date(y, m, d, hh, mm)` (exposes the drift). SEED fixtures use  */
/* `new Date('YYYY-MM-DDT..Z')` (prove no regression). The injected    */
/* zone is read back at runtime via `getTimezoneOffset()` so each      */
/* zone-specific assertion is asserted only when that zone is active.  */
/* ------------------------------------------------------------------ */

/** Minutes east of UTC for a wall-clock instant (positive = UTC+). */
function utcOffsetMinutes(d: Date): number {
  return -d.getTimezoneOffset();
}

const dateFmtOpts = {
  columnFormat: { type: 'date', dateStyle: 'short' },
  defaultLocale: 'en-US',
};

describe('equalsOp format-aware date axis honors LOCAL calendar day', () => {
  it('4. UTC+ boundary (Tokyo): local-midnight cell equals its local-day needle', () => {
    // Format-aware path: the ISO needle is a local day. Tokyo local-midnight cell
    // must equal 2026-01-15, never the UTC-1 day 2026-01-14.
    const cell = new Date(2026, 0, 15, 0, 0);
    expect(callWithFormat('equals', cell, '2026-01-15', dateFmtOpts)).toBe(true);
    expect(callWithFormat('equals', cell, '2026-01-14', dateFmtOpts)).toBe(false);
  });

  it('5. cross-year near UTC midnight (LA): local Dec-31 cell equals 2025-12-31, not 2026-01-01', () => {
    const cell = new Date(2025, 11, 31, 16, 0);
    expect(callWithFormat('equals', cell, '2025-12-31', dateFmtOpts)).toBe(true);
    expect(callWithFormat('equals', cell, '2026-01-01', dateFmtOpts)).toBe(false);
  });

  it('6. not-equals inherits the local-day equals fix (LA cross-year)', () => {
    // not-equals is the strict negation of equals. The local Dec-31 cell IS
    // equal to 2025-12-31, so not-equals must return false.
    const cell = new Date(2025, 11, 31, 16, 0);
    expect(callWithFormat('not-equals', cell, '2025-12-31', dateFmtOpts)).toBe(false);
  });
});

describe('datetime axis honors LOCAL calendar day (day granularity)', () => {
  it('7. LA: datetime-format cell equals its local day, not UTC+1', () => {
    const cell = new Date(2025, 11, 31, 16, 0);
    const dtFmt = { columnFormat: { type: 'datetime' }, defaultLocale: 'en-US' };
    expect(callWithFormat('equals', cell, '2025-12-31', dtFmt)).toBe(true);
    expect(callWithFormat('equals', cell, '2026-01-01', dtFmt)).toBe(false);
  });
});

describe('time axis remains timezone-independent (control)', () => {
  it('8. time-of-day path is unaffected by the date-axis edits', () => {
    // The date-axis edits are gated on `cellValue instanceof Date` (+ a
    // resolved date displayFormat). The genuine time-of-day path stores the
    // canonical ms-timestamp cell and matches a bare `'HH:mm'` needle through
    // the untouched `isBareTimeString` / `toTimeOfDayMs` branch of equalsOp.
    // `toTimeOfDayMs` reads LOCAL hours/minutes, so 09:15-local matches in
    // every zone. (A `Date` cell under a `time` format hits the date-axis
    // branch and is NOT the time path — the time path is the ms cell here.)
    const timeFmt = { columnFormat: { type: 'time' }, defaultLocale: 'en-US' };
    const cellMs = new Date(2026, 0, 15, 9, 15).getTime();
    expect(callWithFormat('equals', cellMs, '09:15', timeFmt)).toBe(true);
    expect(callWithFormat('equals', cellMs, '10:15', timeFmt)).toBe(false);
  });
});

describe('UTC-anchored seed data still matches (no regression)', () => {
  it('9. UTC-midnight seed matches when its LOCAL day equals the seed day (e.g. UTC+ zones)', () => {
    // SEED fixtures (`new Date('...Z')`) are the no-regression control. A
    // UTC-midnight seed's LOCAL day equals the seed day only in zones at or
    // east of UTC (offset >= 0). In UTC-negative zones the seed's local day
    // is the PREVIOUS day — which is correct post-fix behavior, not a
    // regression — so the positive-match assertion is scoped to offset >= 0
    // (the Tokyo run, and the native runner if at/east of UTC).
    const seed = new Date('2026-01-15T00:00:00Z');
    if (utcOffsetMinutes(seed) >= 0) {
      expect(callWithFormat('equals', seed, '2026-01-15', dateFmtOpts)).toBe(true);
    } else {
      // UTC-negative zone (e.g. LA run): the seed's local day is 2026-01-14.
      // Assert the fix reports the LOCAL day consistently (no silent drop to
      // a wrong-but-different day — it deterministically maps to the prior
      // local day, matching how the cell renders in that zone).
      const localDay = seed.getDate();
      expect(localDay).toBe(14);
      expect(callWithFormat('equals', seed, '2026-01-14', dateFmtOpts)).toBe(true);
    }
  });
});

describe('dates and times match at the precision typed', () => {
  const inField = (locale: string, dateStyle = 'short', type = 'date') => ({
    columnFormat: { type, dateStyle, locale },
  });
  const us = inField('en-US');
  const day = (year: number, month: number, date: number, h = 0, m = 0, s = 0, ms = 0) =>
    new Date(year, month - 1, date, h, m, s, ms);
  /** Which of the cells match. */
  const matching = (operator: string, value: unknown, cells: unknown[], opts = {}) =>
    cells.map((cell) => callWithFormat(operator, cell, value, opts));

  it('equals 1/1/2026 is 1 January only', () => {
    const cells = [day(2026, 1, 1), day(2026, 1, 10), day(2026, 10, 1), day(2026, 12, 1)];
    expect(matching('equals', '1/1/2026', cells, us)).toEqual([true, false, false, false]);
    expect(matching('not-equals', '1/1/2026', cells, us)).toEqual([false, true, true, true]);
  });

  it('a date typed as shown matches, with month names or Persian digits', () => {
    const cells = [day(2026, 3, 5, 14), day(2026, 3, 6)];
    expect(matching('equals', 'Mar 5, 2026', cells, inField('en-US', 'medium'))).toEqual([
      true,
      false,
    ]);
    expect(matching('equals', '۱۴۰۴/۱۲/۱۴', cells, inField('fa-IR'))).toEqual([true, false]);
    expect(matching('equals', '۱۴ اسفند ۱۴۰۴', cells, inField('fa-IR', 'medium'))).toEqual([
      true,
      false,
    ]);
  });

  it('equals 09:15 is the whole minute, 09:15:30 the whole second', () => {
    const cells = ['09:14:59', '09:15', '09:15:30', '09:15:59', '09:16'];
    expect(matching('equals', '09:15', cells)).toEqual([false, true, true, true, false]);
    expect(matching('not-equals', '09:15', cells)).toEqual([true, false, false, false, true]);
    expect(matching('equals', '09:15:30', cells)).toEqual([false, false, true, false, false]);
    expect(matching('before', '09:15', cells)).toEqual([true, false, false, false, false]);
    expect(matching('after', '09:15', cells)).toEqual([false, false, false, false, true]);
    const stored = day(2026, 1, 15, 9, 15, 30, 500);
    expect(matching('equals', '09:15', [stored, stored.getTime()])).toEqual([true, true]);
    expect(matching('equals', '09:15:30', [stored, stored.getTime()])).toEqual([true, true]);
  });

  it('between 09:00 and 17:00 includes 17:00:30, in either order', () => {
    const cells = ['08:59:59', '09:00', '17:00:30', '17:01'];
    for (const range of [
      ['09:00', '17:00'],
      ['17:00', '09:00'],
    ]) {
      expect(matching('between', range, cells)).toEqual([false, true, true, false]);
    }
    expect(matching('between', ['17:00:00', '17:00'], cells)).toEqual([false, false, true, false]);
  });

  it('midnight is the first minute of the day, and 23:59 the last', () => {
    const cells = ['00:00', '00:00:30', '23:59:59'];
    expect(matching('equals', '00:00', cells)).toEqual([true, true, false]);
    expect(matching('before', '00:00', cells)).toEqual([false, false, false]);
    expect(matching('after', '23:59', cells)).toEqual([false, false, false]);
    expect(matching('between', ['00:00', '23:59'], cells)).toEqual([true, true, true]);
  });

  it('a typed or ISO day is the whole local day, up to the end of a month or year', () => {
    const cells = [
      day(2025, 12, 30, 23, 59, 59, 999),
      day(2025, 12, 31),
      day(2025, 12, 31, 23, 59, 59, 999),
      day(2026, 1, 1),
    ];
    for (const value of ['12/31/2025', '2025-12-31']) {
      expect(matching('equals', value, cells, us)).toEqual([false, true, true, false]);
      expect(matching('not-equals', value, cells, us)).toEqual([true, false, false, true]);
      expect(matching('before', value, cells, us)).toEqual([true, false, false, false]);
      expect(matching('after', value, cells, us)).toEqual([false, false, false, true]);
    }
    for (const range of [
      ['12/1/2025', '12/31/2025'],
      ['12/31/2025', '2025-12-01'],
    ]) {
      expect(matching('between', range, cells, us)).toEqual([true, true, true, false]);
    }
  });

  it('a day is whole on the days the clocks change', () => {
    // 23 or 25 hours long in New York; also run with TZ=America/New_York.
    for (const [month, date] of [
      [3, 8],
      [11, 1],
    ]) {
      const cells = [
        day(2026, month, date),
        day(2026, month, date, 23, 59, 59),
        day(2026, month, date + 1),
      ];
      expect(matching('equals', `${month}/${date}/2026`, cells, us)).toEqual([true, true, false]);
    }
  });

  it('reads the day first where the field shows it first', () => {
    const cells = [day(2026, 3, 5), day(2026, 5, 3)];
    expect(matching('equals', '3/5/2026', cells, us)).toEqual([true, false]);
    expect(matching('equals', '3/5/2026', cells, inField('en-GB'))).toEqual([false, true]);
    expect(matching('before', '20.03.2026', cells, inField('de-DE'))).toEqual([true, false]);
  });

  it('a date and time matches its minute or second, typed or ISO', () => {
    const field = inField('en-US', 'short', 'datetime');
    const cells = [day(2026, 3, 5, 14, 4, 59), day(2026, 3, 5, 14, 5, 30), day(2026, 3, 5, 14, 6)];
    for (const value of ['3/5/2026, 2:05 PM', '2026-03-05T14:05']) {
      expect(matching('equals', value, cells, field)).toEqual([false, true, false]);
      expect(matching('after', value, cells, field)).toEqual([false, false, true]);
    }
    expect(matching('equals', '3/5/2026', cells, field)).toEqual([true, true, true]);
    expect(matching('equals', '2026-03-05T14:05:30', cells, field)).toEqual([false, true, false]);
    expect(matching('equals', '2026-03-05T14:05:30.001', cells, field)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('matches a time field that stores dates', () => {
    const field = { columnFormat: { type: 'time', locale: 'en-US' } };
    const cells = [day(2026, 3, 5, 14, 5, 30), day(2026, 3, 5, 2, 5)];
    expect(matching('equals', '14:05', cells, field)).toEqual([true, false]);
    expect(matching('equals', '2:05 PM', cells, field)).toEqual([true, false]);
    expect(matching('between', ['2:00 PM', '2:05 PM'], cells, field)).toEqual([true, false]);
  });

  it('reads timestamps and ISO text like dates in a field with a format', () => {
    const at = day(2026, 3, 5, 14);
    const cells = [at, at.getTime(), at.toISOString(), '2026-03-05', '2026-03-06', null, 'n/a'];
    expect(matching('equals', '3/5/2026', cells, us)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('a date that does not exist matches nothing', () => {
    const cells = [day(2026, 3, 2), day(2026, 1, 1), '2026-03-02'];
    for (const [value, opts] of [
      ['2026-02-30', {}],
      ['2026-02-30T00:00', {}],
      ['2026-02-30', us],
      ['2/30/2026', us],
      ['2/30/2026', {}],
    ] as const) {
      for (const operator of ['equals', 'before', 'after']) {
        expect(matching(operator, value, cells, opts), `${operator} ${value}`).toEqual([
          false,
          false,
          false,
        ]);
      }
      expect(matching('between', ['2026-01-01', value], cells, opts)).toEqual([
        false,
        false,
        false,
      ]);
      expect(matching('not-equals', value, cells, opts)).toEqual([true, true, true]);
    }
    expect(matching('equals', '2026-03-02', ['2026-02-30', '2026-02-30T10:00'])).toEqual([
      false,
      false,
    ]);
  });

  it('a field with its own display function reads ISO dates only', () => {
    const field = { columnFormat: { type: 'date', locale: 'en-US', display: () => 'x' } };
    expect(matching('after', '3/5/2026', [day(2026, 3, 9)], field)).toEqual([false]);
    expect(matching('after', '2026-03-05', [day(2026, 3, 9)], field)).toEqual([true]);
  });

  it('finds a date and time typed exactly as shown, in every language', () => {
    const at = day(2026, 3, 5, 14, 5, 30);
    const other = [day(2026, 3, 5, 14, 6), day(2026, 5, 3, 14, 5)];
    // Canadian and Swedish-style dates start like ISO: `2026-03-05, 2:05 p.m.`
    for (const locale of ['en-CA', 'fr-CA', 'en-SE', 'sv-SE', 'en-US', 'fa-IR', 'ar-EG', 'vi-VN']) {
      for (const dateStyle of ['short', 'medium', 'long', 'full'] as const) {
        const shown = new Intl.DateTimeFormat(locale, { dateStyle, timeStyle: 'short' }).format(at);
        const field = inField(locale, dateStyle, 'datetime');
        expect(matching('equals', shown, [at, ...other], field), `${locale} ${shown}`).toEqual([
          true,
          false,
          false,
        ]);
      }
    }
  });

  it('reads ISO dates and times in local digits', () => {
    const cells = [day(2026, 3, 5, 14, 5, 30), day(2026, 3, 6)];
    expect(matching('equals', '٢٠٢٦-٠٣-٠٥', cells, inField('ar-EG'))).toEqual([true, false]);
    expect(matching('equals', '۱۴:۰۵', cells, inField('fa-IR'))).toEqual([true, false]);
    // In a field with the Persian calendar the digits decide: these are Persian, `2026-03-05` is ISO.
    expect(matching('equals', '۱۴۰۴-۱۲-۱۴', cells, inField('fa-IR'))).toEqual([true, false]);
    expect(matching('equals', '2026-03-05', cells, inField('fa-IR'))).toEqual([true, false]);
    expect(matching('equals', '۲۰۲۶-۰۳-۰۵', cells, inField('fa-IR'))).toEqual([true, false]);
  });

  it('between reads dates without separators, and years, as dates', () => {
    const cells = [day(2026, 1, 15, 9), day(2026, 1, 17)];
    expect(matching('between', ['01142026', '01152026'], cells, us)).toEqual([true, false]);
    expect(matching('between', ['2025', '2027'], cells, us)).toEqual([true, true]);
  });

  describe('where the clocks change at midnight', () => {
    const original = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = 'Africa/Cairo';
    });
    afterAll(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });

    it('a day that starts at 01:00 still ends at midnight', () => {
      const cells = [day(2026, 4, 24, 1), day(2026, 4, 24, 23, 59), day(2026, 4, 25, 0, 30)];
      expect(cells[0].getTime()).toBe(day(2026, 4, 24).getTime());
      for (const value of ['4/24/2026', '2026-04-24']) {
        expect(matching('equals', value, cells, us)).toEqual([true, true, false]);
        expect(matching('after', value, cells, us)).toEqual([false, false, true]);
      }
    });
  });

  it('starts-with does not match a date', () => {
    expect(matching('starts-with', '1225', [day(2026, 12, 25)], us)).toEqual([false]);
    expect(matching('starts-with', 'Fri', [day(2026, 12, 25)])).toEqual([false]);
    expect(matching('starts-with', '2026', [day(2026, 12, 25)])).toEqual([false]);
  });

  it('offers exactly seven operators for dates', () => {
    const offered = listOperators()
      .filter((o) => o.appliesToTypes.includes('date') || o.appliesToTypes.includes('universal'))
      .map((o) => o.key);
    expect(offered.sort()).toEqual([
      'after',
      'before',
      'between',
      'equals',
      'is-empty',
      'is-not-empty',
      'not-equals',
    ]);
  });
});
