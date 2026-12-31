import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createPredicate,
  isFilterActive,
  evaluateFilterExpression,
  filterRows,
  type FieldDef,
  type FilterExpression,
} from '..';

interface Person {
  name: string;
  age: number | null;
  active: boolean;
  joined: Date | string | number | null;
}

const fields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text' },
  { name: 'age', label: 'Age', type: 'number' },
  { name: 'active', label: 'Active', type: 'boolean' },
  { name: 'joined', label: 'Joined', type: 'date' },
];

const people: Person[] = [
  { name: 'Ada', age: 36, active: true, joined: '2026-01-14' },
  { name: 'Bob', age: null, active: false, joined: '2026-01-15' },
  { name: 'Cem', age: 52, active: true, joined: '2026-01-16' },
];

const leaf = (field: string, operator: string, value: unknown) =>
  ({ type: 'filter', field, operator, value }) as FilterExpression;
const and = (...children: FilterExpression[]): FilterExpression => ({ type: 'and', children });
const names = (tree: FilterExpression, rows = people) =>
  filterRows(rows, tree, { fields }).map((p) => p.name);

describe('filterRows', () => {
  it('filters by nested groups and keeps the order', () => {
    const tree: FilterExpression = {
      type: 'or',
      children: [
        and(leaf('active', 'equals', true), leaf('age', 'gt', 40)),
        leaf('name', 'contains', 'b'),
      ],
    };
    expect(names(tree)).toEqual(['Bob', 'Cem']);
    expect(names({ ...tree, not: true })).toEqual(['Ada']);
  });

  it('returns a new array with every row for an empty filter', () => {
    const all = filterRows(people, and(), { fields });
    expect(all).toEqual(people);
    expect(all).not.toBe(people);
  });

  it('ignores conditions without a value', () => {
    expect(names(and(leaf('age', 'gt', null)))).toEqual(['Ada', 'Bob', 'Cem']);
    expect(
      names({ type: 'or', children: [leaf('name', 'contains', ''), leaf('name', 'equals', 'ada')] })
    ).toEqual(['Ada']);
  });

  it.each([
    ['joined', ['', '']],
    ['joined', ['2026-01-15', '']],
    ['joined', [null, '2026-01-15']],
    ['joined', [new Date(NaN), new Date()]],
    ['age', ['', '']],
    ['age', [40, ' ']],
  ])('ignores a range on %s until both ends have a value: %j', (field, range) => {
    expect(names(leaf(field, 'between', range))).toEqual(['Ada', 'Bob', 'Cem']);
    expect(names({ type: 'and', not: true, children: [leaf(field, 'between', range)] })).toEqual([
      'Ada',
      'Bob',
      'Cem',
    ]);
  });

  it('compares days on date fields only', () => {
    const rows = [{ ...people[0], name: '2026-01-15T10:00:00Z' }];
    expect(names(leaf('name', 'equals', '2026-01-15'), rows)).toEqual([]);
  });

  it.each(['text', 'select'] as const)('compares NN:NN values as text on a %s field', (type) => {
    const rows = ['90:00', '45:00', '09:15', '09:15:00', null].map((code) => ({ code }));
    const codes = (operator: string, value: string) =>
      filterRows(rows, leaf('code', operator, value), {
        fields: [{ name: 'code', label: 'Code', type }],
      }).map((row) => row.code);

    expect(codes('equals', '90:00')).toEqual(['90:00']);
    expect(codes('not-equals', '45:00')).toEqual(['90:00', '09:15', '09:15:00', null]);
    expect(codes('equals', '09:15')).toEqual(['09:15']);
    expect(codes('not-equals', '09:15')).toEqual(['90:00', '45:00', '09:15:00', null]);
  });

  it.each(['text', 'select'] as const)(
    'compares date-shaped values as text on a %s field',
    (type) => {
      const rows = ['2026-01-15 (draft)', '2026-01-15 (final)', '2026-01-15T00:00:00Z'].map(
        (code) => ({ code })
      );
      const codes = (operator: string, value: string) =>
        filterRows(rows, leaf('code', operator, value), {
          fields: [{ name: 'code', label: 'Code', type }],
        }).map((row) => row.code);

      expect(codes('equals', '2026-01-15 (final)')).toEqual(['2026-01-15 (final)']);
      expect(codes('not-equals', '2026-01-15 (draft)')).toEqual([
        '2026-01-15 (final)',
        '2026-01-15T00:00:00Z',
      ]);
      expect(codes('equals', '2026-01-15')).toEqual([]);
    }
  );

  it.each(['text', 'select'] as const)('skips a date check on a %s field', (type) => {
    const rows = [{ code: '2026-01-15' }, { code: '2026-03-01' }];
    const codes = (tree: FilterExpression) =>
      filterRows(rows, tree, { fields: [{ name: 'code', label: 'Code', type }] }).map(
        (r) => r.code
      );
    const not = (child: FilterExpression): FilterExpression => ({
      type: 'and',
      not: true,
      children: [child],
    });
    const january = leaf('code', 'equals', '2026-01-15');

    for (const check of [
      leaf('code', 'before', '2026-02-01'),
      leaf('code', 'after', '2026-02-01'),
      leaf('code', 'between', ['2026-01-01', '2026-12-31']),
      leaf('code', 'between', ['09:00', '17:00']),
    ]) {
      expect(codes(check)).toEqual(['2026-01-15', '2026-03-01']);
      expect(codes(and(january, not(check)))).toEqual(['2026-01-15']);
      expect(codes({ type: 'or', children: [january, not(check)] })).toEqual(['2026-01-15']);
    }
  });

  it('keeps a between of numbers on a text field', () => {
    const rows = [{ code: '5' }, { code: '50' }];
    const fields: FieldDef[] = [{ name: 'code', label: 'Code', type: 'text' }];
    expect(filterRows(rows, leaf('code', 'between', [1, 10]), { fields })).toEqual([{ code: '5' }]);
  });

  it('still compares times of day on date fields', () => {
    const at = new Date(2026, 0, 15, 9, 15);
    const rows = ['09:15', '09:15:00', at, at.getTime(), '10:15'].map((joined, i) => ({
      ...people[0],
      name: String(i),
      joined,
    }));
    expect(names(leaf('joined', 'equals', '09:15'), rows)).toEqual(['0', '1', '2', '3']);
    expect(names(leaf('joined', 'not-equals', '09:15'), rows)).toEqual(['4']);
  });

  it('compares dates and times on date fields at the precision written', () => {
    const rows = ['09:14:59', '09:15:30', '17:00:30', '17:01'].map((time) => ({
      ...people[0],
      name: time,
      joined: new Date(`2026-01-15T${time}`),
    }));
    expect(names(leaf('joined', 'equals', '09:15'), rows)).toEqual(['09:15:30']);
    expect(names(leaf('joined', 'equals', '2026-01-15T09:15'), rows)).toEqual(['09:15:30']);
    expect(names(leaf('joined', 'between', ['09:15', '17:00']), rows)).toEqual([
      '09:15:30',
      '17:00:30',
    ]);
    expect(names(leaf('joined', 'after', '2026-01-15T09:15'), rows)).toEqual(['17:00:30', '17:01']);
  });

  it('a date that does not exist matches no row', () => {
    const rows = [new Date(2026, 2, 2), '2026-03-02', '2026-03-02T10:00', '2026-02-30T10:00'].map(
      (joined, i) => ({ ...people[0], name: String(i), joined })
    );
    expect(names(leaf('joined', 'equals', '2026-02-30'), rows)).toEqual([]);
    expect(names(leaf('joined', 'after', '2026-02-30'), rows)).toEqual([]);
    expect(names(leaf('joined', 'not-equals', '2026-02-30'), rows)).toEqual(['0', '1', '2', '3']);
    // A row that holds an impossible date is not 2 March either.
    expect(names(leaf('joined', 'equals', '2026-03-02'), rows)).toEqual(['0', '1', '2']);
  });

  it.each(['starts-with', 'ends-with', 'contains', 'not-contains'])(
    'ignores %s on a date field, also inside groups',
    (operator) => {
      const onDate = leaf('joined', operator, '2026-01-15');
      const all = ['Ada', 'Bob', 'Cem'];
      expect(names(onDate)).toEqual(all);
      expect(names({ type: 'and', not: true, children: [onDate] })).toEqual(all);
      expect(names(and({ type: 'or', children: [onDate] }, leaf('age', 'gt', 40)))).toEqual([
        'Cem',
      ]);
      expect(names({ type: 'or', children: [onDate, leaf('name', 'equals', 'ada')] })).toEqual([
        'Ada',
      ]);
    }
  );

  it('ignores empty groups', () => {
    const empty: FilterExpression = { type: 'or', children: [] };
    expect(names(empty)).toEqual(['Ada', 'Bob', 'Cem']);
    expect(names(and(leaf('age', 'gt', 40), empty, { ...empty, not: true }))).toEqual(['Cem']);
  });

  it('accepts a single condition as the tree and does not change it', () => {
    const tree = Object.freeze(leaf('joined', 'after', '2026-01-15'));
    expect(names(tree)).toEqual(['Cem']);
  });
});

describe.each(['America/New_York', 'Asia/Tokyo', 'Africa/Cairo'])(
  'date-only values in %s',
  (zone) => {
    const original = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = zone;
    });
    afterAll(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });

    // Text fields are left as they were.
    it('reads date-shaped text as text on a text field', () => {
      const rows = ['2026-01-15T00:00:00Z', '2026-01-15'].map((name) => ({ ...people[0], name }));
      expect(names(leaf('name', 'equals', '2026-01-15'), rows)).toEqual(['2026-01-15']);
      const time = [{ ...people[0], name: '00:00' }];
      expect(names(leaf('name', 'equals', '1970-01-01'), time)).toEqual([]);
    });

    // 00:30 and 23:30 local time fall on another UTC day in New York or Tokyo.
    it.each([
      ['Date', (d: Date) => d],
      ['timestamp', (d: Date) => d.getTime()],
      ['ISO string', (d: Date) => d.toISOString()],
      ['date and time with a space', (d: Date) => d.toISOString().replace('T', ' ')],
    ])('compares the local calendar day of a %s', (_name, store) => {
      const rows = [
        new Date(2026, 0, 14, 23, 30),
        new Date(2026, 0, 15, 0, 30),
        new Date(2026, 0, 15, 23, 30),
        new Date(2026, 0, 16, 0, 30),
      ].map((d, i) => ({ ...people[0], name: String(i), joined: store(d) }));

      expect(names(leaf('joined', 'equals', '2026-01-15'), rows)).toEqual(['1', '2']);
      expect(names(leaf('joined', 'equals', ' 2026-01-15 '), rows)).toEqual(['1', '2']);
      expect(names(leaf('joined', 'not-equals', '2026-01-15'), rows)).toEqual(['0', '3']);
      expect(names(leaf('joined', 'before', '2026-01-15'), rows)).toEqual(['0']);
      expect(names(leaf('joined', 'after', '2026-01-15'), rows)).toEqual(['3']);
      expect(names(leaf('joined', 'between', ['2026-01-15', '2026-01-16']), rows)).toEqual([
        '1',
        '2',
        '3',
      ]);
    });

    it('still compares exact moments when the filter value has a time', () => {
      const rows = [{ ...people[0], joined: new Date('2026-01-15T10:00:00Z') }];
      expect(names(leaf('joined', 'after', '2026-01-15T09:59:00Z'), rows)).toHaveLength(1);
      expect(names(leaf('joined', 'after', '2026-01-15T10:00:00Z'), rows)).toHaveLength(0);
    });
  }
);

it('createPredicate tests one row and leaves empty dates out', () => {
  const test = createPredicate<Person>(leaf('joined', 'before', '2030-01-01'), { fields });
  expect(test(people[0])).toBe(true);
  expect(test({ ...people[0], joined: null })).toBe(false);
});

describe('filterRows: empty cells', () => {
  const rows = [
    { name: 'nan', active: NaN },
    { name: 'blank', active: '  ' },
    { name: 'yes', active: true },
    { name: 'no', active: 0 },
  ];
  const match = (operator: string, value: unknown = null) =>
    filterRows(rows, leaf('active', operator, value), { fields }).map((r) => r.name);

  it('counts NaN and blank text as empty on a yes/no field', () => {
    expect(match('is-empty')).toEqual(['nan', 'blank']);
    expect(match('is-not-empty')).toEqual(['yes', 'no']);
    expect(match('equals', true)).toEqual(['yes']);
    expect(match('equals', false)).toEqual(['no']);
  });

  it.each(['number', 'date'] as const)('counts blank text as empty on a %s field', (type) => {
    const only = { fields: [{ name: 'value', label: 'Value', type }] };
    const blank = [{ value: ' \t' }];
    expect(filterRows(blank, leaf('value', 'is-empty', null), only)).toEqual(blank);
    expect(filterRows(blank, leaf('value', 'is-not-empty', null), only)).toEqual([]);
  });

  it.each(['text', 'select'] as const)('keeps blank text as a value on a %s field', (type) => {
    const only = { fields: [{ name: 'value', label: 'Value', type }] };
    expect(filterRows([{ value: '  ' }], leaf('value', 'is-empty', null), only)).toEqual([]);
  });
});

describe('filterRows: a broken value is no value for text operators', () => {
  const broken = [{ name: NaN }, { name: new Date('x') }];
  const count = (operator: string, value: string) =>
    filterRows(broken, leaf('name', operator, value), { fields }).length;

  it.each([
    ['contains', 'a'],
    ['starts-with', 'n'],
    ['starts-with', 'inv'],
    ['ends-with', 'n'],
    ['ends-with', 'date'],
    ['equals', 'NaN'],
    ['equals', 'Invalid Date'],
  ])('%s %s does not match it', (operator, value) => {
    expect(count(operator, value)).toBe(0);
  });

  it.each([
    ['not-contains', 'a'],
    ['not-equals', 'NaN'],
  ])('%s %s keeps it', (operator, value) => {
    expect(count(operator, value)).toBe(2);
  });
});

describe('filterRows: only a date field reads equals values as times', () => {
  const rows = [{ v: '09:15:00' }, { v: '09:15' }];
  const match = (field: string, type: FieldDef['type'] | null) =>
    filterRows(
      rows.map((r) => ({ [field]: r.v })),
      leaf(field, 'equals', '09:15'),
      {
        fields: type ? [{ name: field, label: field, type }] : [],
      }
    ).length;

  it.each(['text', 'select', 'number', 'boolean', null] as const)(
    'compares as text: %s',
    (type) => {
      expect(match('v', type)).toBe(1);
    }
  );

  it('compares as a time on a date field', () => {
    expect(match('v', 'date')).toBe(2);
  });
});

describe.each(['America/New_York', 'Europe/Istanbul', 'Asia/Tokyo'])(
  'filterRows: a date-only cell is local midnight in %s',
  (zone) => {
    const original = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = zone;
    });
    afterAll(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });

    const count = (operator: string, value: string) =>
      filterRows([{ joined: '2026-01-15' }], leaf('joined', operator, value), { fields }).length;

    it('compares it with a date and time', () => {
      expect(count('equals', '2026-01-15T00:00')).toBe(1);
      expect(count('after', '2026-01-15T02:00')).toBe(0);
      expect(count('before', '2026-01-15T00:00')).toBe(0);
      expect(count('before', '2026-01-15T02:00')).toBe(1);
    });
  }
);

describe('strictMatching', () => {
  const found = (type: FieldDef['type'], cell: unknown, value: unknown, operator = 'equals') =>
    [false, true].map(
      (strictMatching) =>
        filterRows([{ v: cell }], leaf('v', operator, value), {
          fields: [{ name: 'v', label: 'V', type }],
          strictMatching,
        }).length
    );
  const day = new Date(2026, 0, 15, 9, 15);

  it.each([
    ['number', '007', 7],
    ['number', '0x7', 7],
    ['number', true, 1],
    ['boolean', 2, true],
    ['boolean', 'yes', true],
    ['boolean', 0, false],
    ['text', 7, '7'],
    ['date', day.getTime(), '2026-01-15'],
    ['date', '2026-01-15T09:15', '2026-01-15'],
    ['date', '09:15:00', '09:15'],
    ['date', '2026-01-15T09:15', '2026-01-15T09:15:00'],
    ['date', '2026-01-15', new Date(2026, 0, 15)],
  ] as const)('matches a %s cell %j with %j only when converting', (type, cell, value) => {
    expect(found(type, cell, value)).toEqual([1, 0]);
    expect(found(type, cell, value, 'not-equals')).toEqual([0, 1]);
  });

  it.each([
    ['number', 7, 7],
    ['boolean', true, true],
    ['text', 'Ada', 'ada'],
    ['date', day, '2026-01-15'],
    ['date', day, '09:15'],
    ['date', day, '2026-01-15T09:15'],
    ['date', day, day],
    ['date', '2026-01-15', '2026-01-15'],
    ['date', '09:15', '09:15'],
  ] as const)('matches a %s cell %j with %j in both modes', (type, cell, value) => {
    expect(found(type, cell, value)).toEqual([1, 1]);
  });

  it('reaches evaluateFilterExpression', () => {
    const match = (strictMatching: boolean) =>
      evaluateFilterExpression(leaf('v', 'equals', 7), null, () => '7', { strictMatching });
    expect([match(false), match(true)]).toEqual([true, false]);
  });
});

describe('number checks on a date field', () => {
  const rows = [{ v: '2026-01-15' }, { v: new Date(2026, 2, 1) }];
  const count = (tree: FilterExpression) =>
    filterRows(rows, tree, { fields: [{ name: 'v', label: 'V', type: 'date' }] }).length;

  it.each([
    ['gt', 5],
    ['gte', 5],
    ['lt', 5],
    ['lte', 5],
    ['between', [1, 10]],
  ])('skips %s, also inside not', (operator, value) => {
    const check = leaf('v', operator, value);
    expect(count(check)).toBe(2);
    expect(count({ type: 'and', not: true, children: [check] })).toBe(2);
  });
});

describe('a field named like a built-in property', () => {
  const builtins = Object.getOwnPropertyNames(Object.prototype);
  class Plain {
    a = 1;
  }
  const rowsWithout: [string, object][] = [
    ['a plain object', { a: 1 }],
    ['an object without a prototype', Object.assign(Object.create(null), { a: 1 })],
    ['a class instance', new Plain()],
  ];

  it.each(rowsWithout)('has no value on %s', (_, row) => {
    for (const name of builtins) {
      const matches = (operator: string, value: unknown) =>
        createPredicate(leaf(name, operator, value), { fields: [] })(row);
      expect([name, matches('is-empty', null)]).toEqual([name, true]);
      expect([name, matches('is-not-empty', null)]).toEqual([name, false]);
      expect([name, matches('contains', 'o')]).toEqual([name, false]);
    }
  });

  it('is read when the row has it', () => {
    // `JSON.parse` makes `__proto__` an own property, like any other key.
    const row = JSON.parse('{"constructor": "Ada", "toString": "Bob", "__proto__": "Cem"}');
    for (const [name, value] of [
      ['constructor', 'Ada'],
      ['toString', 'Bob'],
      ['__proto__', 'Cem'],
    ]) {
      expect(createPredicate(leaf(name, 'equals', value), { fields: [] })(row)).toBe(true);
    }
  });

  it('still reads a getter of a class and of its parent class', () => {
    class Base {
      get first() {
        return 'Ada';
      }
    }
    class Child extends Base {
      get last() {
        return 'Lovelace';
      }
    }
    const tree = and(leaf('first', 'equals', 'Ada'), leaf('last', 'equals', 'Lovelace'));
    expect(createPredicate(tree, { fields: [] })(new Child())).toBe(true);
  });
});

describe('a value of only whitespace on a number, date or yes/no field', () => {
  const types = ['number', 'date', 'boolean', 'text', 'select'] as const;
  const rows = [{ v: '  ' }, { v: 'x' }];
  const count = (operator: string, type: (typeof types)[number], not = false) => {
    const tree = { ...and(leaf('v', operator, '  ')), ...(not && { not }) };
    return filterRows(rows, tree, { fields: [{ name: 'v', label: 'v', type }] }).length;
  };

  it.each([false, true])('is ignored, also in a not group (not: %s)', (not) => {
    for (const type of ['number', 'date', 'boolean'] as const) {
      expect([count('equals', type, not), count('not-equals', type, not)]).toEqual([2, 2]);
    }
  });

  it('is still a value on a text or select field', () => {
    for (const type of ['text', 'select'] as const) {
      expect([count('equals', type), count('not-equals', type)]).toEqual([1, 1]);
      expect([count('equals', type, true), count('not-equals', type, true)]).toEqual([1, 1]);
    }
  });
});

describe('isFilterActive with fields', () => {
  const skipped = [
    leaf('joined', 'gt', 5),
    leaf('joined', 'contains', '2026'),
    leaf('name', 'before', '2026-01-15'),
    leaf('joined', 'equals', '  '),
    leaf('name', 'contains', ''),
    leaf('name', 'no-such-operator', 'x'),
  ];
  const active = (tree: FilterExpression) => isFilterActive(tree, { fields });

  it('is false when every condition is skipped, also inside a not group', () => {
    for (const condition of skipped) {
      expect(active(condition)).toBe(false);
      expect(active({ type: 'and', not: true, children: [condition] })).toBe(false);
    }
    expect(active(and(...skipped, and()))).toBe(false);
  });

  it('is true when one condition is applied', () => {
    expect(active(and(...skipped, leaf('name', 'contains', 'a')))).toBe(true);
    expect(active({ type: 'and', not: true, children: [leaf('joined', 'is-empty', null)] })).toBe(
      true
    );
    expect(active(leaf('not-declared', 'gt', 5))).toBe(true);
  });
});
