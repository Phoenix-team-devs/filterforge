/**
 * Filtering plain JavaScript objects with a filter tree.
 */
import { evaluateFilterExpression, isFilterActive, type ColumnFilterContext } from './evaluator';
import type { FilterExpression, FilterOperator } from './types';
import { misfitsField } from './builtins';

export type FieldType = 'text' | 'number' | 'date' | 'boolean' | 'select';

export interface FieldOption {
  value: string | number;
  label: string;
}

/** One field a filter can use. */
export interface FieldDef {
  /** The key of the value in a row, and the `field` of a condition. */
  name: string;
  label: string;
  type: FieldType;
  /** The choices of a `'select'` field. */
  options?: readonly FieldOption[];
  /**
   * The operators to offer. Default: the usual operators of the type. For a date these are `equals`,
   * `not-equals`, `before`, `after`, `between`, `is-empty` and `is-not-empty`.
   */
  operators?: readonly FilterOperator[];
}

export interface RowFilterOptions {
  fields: readonly FieldDef[];
  /**
   * `false` (default): `equals` and `not-equals` convert between types, so the text `'007'` equals the
   * number `7`. `true`: no converting between types; date text still matches a `Date` cell on a date field.
   */
  strictMatching?: boolean;
}

/**
 * Turns a filter tree into a function that tests one row.
 *
 * Conditions without a value yet and empty groups are ignored. A field a row does not have counts as
 * no value, also when its name is a built-in such as `constructor`. On a `'date'` field, a `YYYY-MM-DD`
 * filter value matches the calendar day in the local time zone, whether the row holds a `Date`, a
 * timestamp or an ISO string. A value with a time matches the whole minute or second it names.
 * With `strictMatching`, `equals` and `not-equals` read only a `Date` cell as a date.
 *
 * A condition that does not fit its field is ignored too: a text operator such as `starts-with`, a number
 * check such as `gt` or a `between` of numbers on a `'date'` field, or `before`, `after` and a `between` of
 * dates on a `'text'` or `'select'` field.
 *
 * Only on a `'date'` field are `equals` and `not-equals` values read as dates or times. On any other
 * field a value such as `09:15` is compared as text.
 *
 * On a `'number'`, `'date'` or `'boolean'` field, text with only whitespace counts as empty.
 */
export function createPredicate<Row extends object>(
  tree: FilterExpression,
  { fields, strictMatching }: RowFilterOptions
): (row: Row) => boolean {
  const types = new Map(fields.map((f) => [f.name, f.type]));
  // What the operators need to know about a field: only a date field reads a value as a date or time,
  // and in a number, date or yes/no field text with only whitespace is empty.
  const columnContext = new Map<string, ColumnFilterContext>(
    fields.map((f) => {
      const isText = f.type === 'text' || f.type === 'select';
      return [f.name, { isText, blankIsEmpty: !isText, isDate: f.type === 'date' }];
    })
  );
  /** Returns `null` for a node with nothing to test. */
  const prepare = (node: FilterExpression): FilterExpression | null => {
    if (node.type !== 'filter') {
      const children = node.children.map(prepare).filter((child) => child !== null);
      return children.length > 0 ? { ...node, children: children as FilterExpression[] } : null;
    }
    if (!isFilterActive(node)) return null;
    // A field that is not declared is not a date field.
    if (!columnContext.has(node.field)) columnContext.set(node.field, { isDate: false });
    const type = types.get(node.field);
    return type && misfitsField(type, node.operator, node.value) ? null : node;
  };

  const prepared = prepare(tree);
  if (prepared === null) return () => true;
  return (row) => {
    // Getters of a class live on its prototype, so inherited values are read too, except the names
    // every object has from `Object.prototype`: `constructor`, `toString`, `__proto__` and the like.
    const getValue = (field: string) =>
      Object.prototype.hasOwnProperty.call(row, field) || !(field in Object.prototype)
        ? (row as Record<string, unknown>)[field]
        : undefined;
    return evaluateFilterExpression(prepared, row, getValue, { columnContext, strictMatching });
  };
}

/** Returns the rows that match the filter tree, in the same order. */
export function filterRows<Row extends object>(
  rows: readonly Row[],
  tree: FilterExpression,
  options: RowFilterOptions
): Row[] {
  return rows.filter(createPredicate<Row>(tree, options));
}
