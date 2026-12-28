/**
 * Filtering plain JavaScript objects with a filter tree.
 */
import { evaluateFilterExpression, isFilterActive, type ColumnFilterContext } from './evaluator';
import type { FilterExpression, FilterLeaf, FilterOperator } from './types';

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
  /** The operators to offer. Default: the usual operators of the type. */
  operators?: readonly FilterOperator[];
}

export interface RowFilterOptions {
  fields: readonly FieldDef[];
}

/**
 * Turns a filter tree into a function that tests one row.
 *
 * Conditions without a value yet and empty groups are ignored. On a `'date'` field, a `YYYY-MM-DD` filter value
 * matches the calendar day in the local time zone, whether the row holds a `Date`, a timestamp or
 * an ISO string. A range compares days only when both ends are `YYYY-MM-DD`.
 *
 * On a `'text'` or `'select'` field, `equals` and `not-equals` compare a value such as `09:15` as text,
 * not as a time.
 */
export function createPredicate<Row extends object>(
  tree: FilterExpression,
  { fields }: RowFilterOptions
): (row: Row) => boolean {
  const dateFields = new Set(fields.filter((f) => f.type === 'date').map((f) => f.name));
  // Tells `equals` and `not-equals` that a value shaped like a time is text in these fields.
  const columnContext = new Map<string, ColumnFilterContext>(
    fields
      .filter((f) => f.type === 'text' || f.type === 'select')
      .map((f) => [f.name, { isText: true }])
  );
  // Leaves that compare calendar days read their field through this map.
  const dayFields = new Map<string, string>();

  const prepare = (node: FilterExpression): FilterExpression => {
    if (node.type !== 'filter') {
      return { ...node, children: node.children.filter(isFilterActive).map(prepare) };
    }
    if (!dateFields.has(node.field) || !comparesDays(node)) return node;
    const key = `\0day:${node.field}`; // cannot clash with a real field name
    dayFields.set(key, node.field);
    return { ...node, field: key };
  };

  if (!isFilterActive(tree)) return () => true;
  const prepared = prepare(tree);
  return (row) => {
    const values = row as Record<string, unknown>;
    const getValue = (field: string) => {
      const dayField = dayFields.get(field);
      return dayField === undefined ? values[field] : toLocalDay(values[dayField]);
    };
    return evaluateFilterExpression(prepared, row, getValue, { columnContext });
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

const DAY_OPERATORS = new Set<string>(['equals', 'not-equals', 'before', 'after', 'between']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function comparesDays({ operator, value }: FilterLeaf): boolean {
  const values: readonly unknown[] = Array.isArray(value) ? value : [value];
  return DAY_OPERATORS.has(operator) && values.every((v) => typeof v === 'string' && DAY.test(v));
}

/** The value's local calendar day as `YYYY-MM-DD`; anything that is not a date is returned as is. */
function toLocalDay(value: unknown): unknown {
  const isDate =
    value instanceof Date ||
    typeof value === 'number' ||
    (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(value));
  if (!isDate) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number, length: number) => String(n).padStart(length, '0');
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}
