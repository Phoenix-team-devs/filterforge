import type { FieldFormat } from '../formatting/types';

/**
 * FilterForge filter model. A recursive expression tree of group nodes
 * (AND / OR composition) and filter-leaf nodes (field + operator + value).
 *
 * Serializable JSON (no functions, no symbols) — consumers can round-trip via
 * `JSON.stringify` / `JSON.parse` for URL or storage persistence.
 *
 * The empty tree is the canonical "no filters active" form:
 *   `{ type: 'and', children: [] }`
 */
export type FilterExpression = FilterGroup | FilterLeaf;

export interface FilterGroup {
  readonly type: 'and' | 'or';
  /**
   * When `true`, the group matches exactly the rows it would otherwise leave out. Default `false`.
   * Conditions inside it that have no value yet are ignored, and a group with nothing left to test
   * matches every row, so an unfinished condition never empties the result.
   */
  readonly not?: boolean;
  readonly children: readonly FilterExpression[];
}

export interface FilterLeaf {
  readonly type: 'filter';
  /** The name of the field this condition tests (`FieldDef.name`). */
  readonly field: string;
  readonly operator: FilterOperator;
  readonly value: FilterLeafValue;
  /**
   * Case-sensitivity flag for text + string-coercible operators. Default
   * `false` (case-insensitive). Ignored by operators that have no case axis (numeric
   * comparisons, the empty-axis operators).
   */
  readonly caseSensitive?: boolean;
}

/**
 * Operator string union. Held as a string union (not an enum) so JSON
 * round-trips are trivial and forward-compat additions are additive without
 * value-mapping work.
 */
export type FilterOperator =
  // text
  | 'contains'
  | 'not-contains'
  | 'equals'
  | 'not-equals'
  | 'starts-with'
  | 'ends-with'
  // number
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  // date / time
  | 'before'
  | 'after'
  // boolean — uses `'equals'` from the text/number axis
  // universal empty-axis
  | 'is-empty'
  | 'is-not-empty'
  // consumer-defined operators register additional string keys at runtime
  // (see `operatorRegistry`).
  // `Record<never, never>` rather than `{}`: same "keep the literal-union autocomplete
  // while still accepting any string" idiom, without the banned `{}` type.
  | (string & Record<never, never>);

/**
 * `FilterLeaf.value` varies by operator:
 * - Text operators: `string`.
 * - Number `equals` / `not-equals` / `gt` / `gte` / `lt` / `lte`: `number`.
 *   `between`: `[number, number]` (inclusive on both ends).
 * - Date/time `equals` / `not-equals` / `before` / `after`: ISO-8601 string
 *   or `Date`. `between`: `[ISO-string-or-Date, ISO-string-or-Date]`.
 * - Boolean `equals`: `boolean`.
 * - `is-empty` / `is-not-empty`: ignored (canonical: `null`).
 */
export type FilterLeafValue =
  | string
  | number
  | boolean
  | Date
  | null
  | readonly [number, number]
  | readonly [string, string]
  | readonly [Date, Date]
  | readonly [string | Date, string | Date]
  | readonly [number | null, number | null]
  | readonly [string | Date | null, string | Date | null];

/**
 * Per-type validity hint. An operator dropdown lists the operators whose
 * `appliesToTypes` includes the field's axis (`'text' | 'number' | 'date' | 'boolean'`).
 * The `'universal'` axis means the operator applies to every type
 * (e.g., `is-empty`, `is-not-empty`).
 */
export type OperatorTypeAxis = 'text' | 'number' | 'date' | 'boolean' | 'universal';

/**
 * Hint used by the value-input dispatcher to pick the correct HTML control.
 */
export type ValueInputKind =
  | 'text' // <input type="text">
  | 'number' // <input type="number">
  | 'date' // <input type="date">
  | 'datetime' // <input type="datetime-local">
  | 'time' // <input type="time">
  | 'boolean' // <select> with true / false
  | 'range-number' // two <input type="number"> for `between`-like operators
  | 'range-date' // two date inputs for `between`-like date operators
  | 'none'; // no value input (empty-axis operators)

/**
 * Definition of a single operator. Consumers register custom operators via
 * `defineOperator(...)`; built-in operators are defined the same way and
 * registered at module load.
 */
export interface OperatorDefinition {
  /**
   * String key — must be unique across the registry. Public from first
   * registration; renaming is a breaking change for consumers using it.
   */
  key: string;
  /** Display label shown in an operator dropdown. */
  label: string;
  /**
   * Per-type validity hint (controls which operator dropdowns show this
   * operator). One axis per definition; for cross-axis operators, register
   * multiple definitions or use `'universal'`.
   */
  appliesToTypes: readonly OperatorTypeAxis[];
  /**
   * Value-input kind hint. The UI dispatcher uses this to pick the HTML
   * control rendered next to the operator dropdown.
   */
  valueInputKind: ValueInputKind;
  /**
   * Whether case-sensitivity applies to this operator. `false` for numeric
   * / date / boolean / empty-axis operators. Drives whether the
   * `caseSensitive` flag on a leaf takes effect.
   */
  caseSensitive: boolean;
  /**
   * Whether this operator ignores its `value` field (the empty-axis
   * operators). Drives `isFilterActive` derivation.
   */
  ignoresValue: boolean;
  /**
   * Per-operator "is value empty" predicate. Drives `isFilterActive`.
   * For `ignoresValue: true` operators, this returns `false`
   * unconditionally (they always count as active).
   */
  isValueEmpty: (leafValue: FilterLeafValue) => boolean;
  /**
   * Per-operator predicate. Returns `true` iff the cell value matches the
   * leaf's value under this operator's semantics. `caseSensitive` is the
   * resolved flag.
   *
   * `opts` carries the field's display format and the default
   * locale so operators can coerce typed input against that display
   * format (e.g., `equals` and `before` on a date field).
   * The fields after `caseSensitive`, `isText`, `blankIsEmpty`, `isDate` and `strictMatching` included, are optional — existing operators that destructure only
   * `caseSensitive` continue to work unchanged; consumer-defined operators
   * may opt into format-aware behavior by reading the new fields directly.
   */
  applies: (
    cellValue: unknown,
    leafValue: FilterLeafValue,
    opts: {
      caseSensitive: boolean;
      /**
       * The field's display format.
       * Operators consume this to derive the locale-format token
       * used for typed-input coercion. `undefined` when the field has no
       * format declared.
       */
      columnFormat?: FieldFormat;
      /**
       * The locale to use when `columnFormat.locale` is not set. `undefined`
       * means the `Intl` default applies.
       */
      defaultLocale?: string;
      /** `true` when the field holds text, so a value such as `09:15` is not a time. */
      isText?: boolean;
      /** `true` for a number, date or yes/no field, where text with only whitespace counts as empty. */
      blankIsEmpty?: boolean;
      /** `false` when the field does not hold dates or times, so `equals` compares a text value as text. */
      isDate?: boolean;
      /** `true` when a value must not be converted to another type to match. */
      strictMatching?: boolean;
    }
  ) => boolean;
}
