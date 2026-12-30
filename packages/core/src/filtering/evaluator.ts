/**
 * Pure filter-expression evaluator + active-filter derivation +
 * structural-equality predicate.
 */
import type { FilterExpression, FilterGroup, FilterLeaf } from './types';
import type { FieldFormat } from '../formatting/types';
import { getOperatorDefinition } from './operatorRegistry';

/**
 * Per-field context: the field's display format, the default locale and whether it holds text, passed down to the
 * operators. Optional everywhere — `undefined` falls back to the no-format operator path (direct ISO matching).
 */
export interface ColumnFilterContext {
  columnFormat?: FieldFormat;
  defaultLocale?: string;
  /** `true` when the field holds text, so a value such as `09:15` is not read as a time. */
  isText?: boolean;
  /** `true` for a number, date or yes/no field, where text with only whitespace counts as empty. */
  blankIsEmpty?: boolean;
  /** `false` when the field does not hold dates or times, so `equals` compares a text value as text. */
  isDate?: boolean;
}

export interface EvaluateFilterExpressionOptions {
  /**
   * Context per field name. When omitted, operators receive
   * `columnFormat`, `defaultLocale`, `isText`, `blankIsEmpty` and `isDate` as `undefined` — equivalent to
   * the behavior before format-aware coercion.
   */
  columnContext?: ReadonlyMap<string, ColumnFilterContext>;
  /** `true`: `equals` and `not-equals` do not convert between types. Default `false`. */
  strictMatching?: boolean;
}

/**
 * Evaluate the tree against a single row. `getValue(field)` reads the
 * row's value for the leaf's field.
 *
 * This is the low-level evaluator: conditions without a value and empty groups are evaluated as they
 * stand (an empty `or` group matches nothing). `createPredicate` skips them first.
 *
 * Unknown operators evaluate to `true` (no constraint) — preserves
 * degradation if a tree references an operator that's been unregistered
 * post-load.
 */
export function evaluateFilterExpression(
  tree: FilterExpression,
  _row: unknown,
  getValue: (field: string) => unknown,
  options?: EvaluateFilterExpressionOptions
): boolean {
  return evalNode(tree, getValue, options);
}

/**
 * `activeOnly` is set inside a `not` group: nodes that are not active (no value yet, unknown
 * operator, empty group) are skipped there. They count as "no constraint", and negating that would
 * hide every row.
 */
function evalNode(
  node: FilterExpression,
  getValue: (field: string) => unknown,
  options: EvaluateFilterExpressionOptions | undefined,
  activeOnly = false
): boolean {
  if (node.type === 'and' || node.type === 'or') {
    if (node.not) {
      return !isNodeActive(node) || !evalChildren(node, getValue, options, true);
    }
    return evalChildren(node, getValue, options, activeOnly);
  }
  // Leaf node. Use a runtime type check to narrow to FilterLeaf so TS sees
  // the discriminated-union field set.
  if (node.type === 'filter') {
    return evalLeaf(node, getValue, options);
  }
  return true;
}

function evalChildren(
  group: FilterGroup,
  getValue: (field: string) => unknown,
  options: EvaluateFilterExpressionOptions | undefined,
  activeOnly: boolean
): boolean {
  // Vacuous AND = true, vacuous OR = false; both short-circuit.
  const isAnd = group.type === 'and';
  for (const child of group.children) {
    if (activeOnly && !isNodeActive(child)) continue;
    if (evalNode(child, getValue, options, activeOnly) !== isAnd) return !isAnd;
  }
  return isAnd;
}

function evalLeaf(
  leaf: FilterLeaf,
  getValue: (field: string) => unknown,
  options: EvaluateFilterExpressionOptions | undefined
): boolean {
  const def = getOperatorDefinition(leaf.operator);
  if (!def) return true; // unknown operator — no constraint
  const cellValue = getValue(leaf.field);
  const caseSensitive = def.caseSensitive ? (leaf.caseSensitive ?? false) : false;
  const ctx = options?.columnContext?.get(leaf.field);
  return def.applies(cellValue, leaf.value, {
    caseSensitive,
    columnFormat: ctx?.columnFormat,
    defaultLocale: ctx?.defaultLocale,
    isText: ctx?.isText,
    blankIsEmpty: ctx?.blankIsEmpty,
    isDate: ctx?.isDate,
    strictMatching: options?.strictMatching,
  });
}

/**
 * Whether the tree filters anything at all.
 *
 * - Empty group (no children) → not active.
 * - Leaf with empty value (per operator's `isValueEmpty`) → not active.
 * - Leaf with `ignoresValue: true` (is-empty / is-not-empty) → always
 *   active.
 * - Unknown operator → not active.
 * - Group with at least one active descendant → active.
 */
export function isFilterActive(tree: FilterExpression): boolean {
  return isNodeActive(tree);
}

function isNodeActive(node: FilterExpression): boolean {
  if (node.type === 'and' || node.type === 'or') {
    for (const child of node.children) {
      if (isNodeActive(child)) return true;
    }
    return false;
  }
  // Leaf — narrow via discriminator check.
  if (node.type !== 'filter') return false;
  const def = getOperatorDefinition(node.operator);
  if (!def) return false;
  if (def.ignoresValue) return true;
  return !def.isValueEmpty(node.value);
}

/**
 * Structural equality on the tree. Useful to skip
 * no-op change callbacks.
 *
 * - Group nodes compare equal iff `type` and `not` match AND `children` are
 *   pair-wise equal in order.
 * - Leaf nodes compare equal iff `field`, `operator`, `caseSensitive`,
 *   and `value` all match. Arrays inside `value` compare element-wise.
 * - Date instances compare by `getTime()`.
 * - Mixed group/leaf shapes are unequal.
 */
export function isFilterExpressionEqual(a: FilterExpression, b: FilterExpression): boolean {
  return nodesEqual(a, b);
}

function nodesEqual(a: FilterExpression, b: FilterExpression): boolean {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  if (a.type === 'and' || a.type === 'or') {
    const bg = b as FilterGroup;
    if ((a.not ?? false) !== (bg.not ?? false)) return false;
    if (a.children.length !== bg.children.length) return false;
    for (let i = 0; i < a.children.length; i++) {
      if (!nodesEqual(a.children[i], bg.children[i])) return false;
    }
    return true;
  }
  // Leaf branch — narrow both sides.
  const al: FilterLeaf = a as FilterLeaf;
  const bl: FilterLeaf = b as FilterLeaf;
  if (al.field !== bl.field) return false;
  if (al.operator !== bl.operator) return false;
  if ((al.caseSensitive ?? false) !== (bl.caseSensitive ?? false)) return false;
  return leafValuesEqual(al.value, bl.value);
}

function leafValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  // Date pair-wise.
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  // Array (range) pair-wise.
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!leafValuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  // NaN coalescing.
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    return a === b;
  }
  return false;
}
