/**
 * Checks JSON against the FilterForge filter format, version 1. The format is described in
 * `spec/filter-json-v1.md`; the tests hold this file and the JSON Schema to the same answers.
 */
import type { FieldDef } from '../filtering/rows';
import type { FilterExpression, FilterLeafValue } from '../filtering/types';
import { isBlankForField, misfitsField } from '../filtering/builtins';

export const FILTER_SPEC_VERSION = 1;

export interface FilterValidationError {
  /** Where the problem is, as a JSON Pointer: `/children/0/value`. Empty for the whole document. */
  path: string;
  message: string;
}

export type FilterValidationResult =
  | { ok: true; value: FilterExpression; errors: readonly [] }
  | { ok: false; value: null; errors: readonly FilterValidationError[] };

/** Groups may be nested this deep. Protects against documents made to overflow the stack. */
const MAX_DEPTH = 100;

// The same patterns as in the JSON Schema. `$(?!\n)`: in some languages `$` also matches before a
// final line break.
/** A calendar day that exists. */
export const DAY_PATTERN =
  /^(?!0000)(?:[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29)$(?!\n)/;
/** A day and a time, optionally with an offset. */
export const DATE_TIME_PATTERN =
  /^(?!0000)(?:[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29)T(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9](?:\.[0-9]+)?)?(?:Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+-]14:00)?$(?!\n)/;
/** A time of day. */
export const TIME_PATTERN = /^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$(?!\n)/;
/** Text written as a date, or a date and time, whether or not it exists. */
export const DATE_SHAPE_PATTERN =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-][0-9]{2}:[0-9]{2})?)?$(?!\n)/;

type JsonObject = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString: Check = (v) => typeof v === 'string';
const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const isBoolean: Check = (v) => typeof v === 'boolean';
const isDay: Check = (v) => typeof v === 'string' && DAY_PATTERN.test(v);
const isDateTime: Check = (v) => typeof v === 'string' && DATE_TIME_PATTERN.test(v);
const isTime: Check = (v) => typeof v === 'string' && TIME_PATTERN.test(v);
const isPairOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.length === 2 && check(v[0]) && check(v[1]);
const anyOf =
  (...checks: Check[]): Check =>
  (v) =>
    checks.some((check) => check(v));

const isText: Check = (v) => typeof v === 'string' && v !== '';
/** Only for a field known to hold dates: elsewhere `2026-02-30` is ordinary text. */
const isTextOrRealDate: Check = (v) =>
  isText(v) && (!DATE_SHAPE_PATTERN.test(v as string) || isDay(v) || isDateTime(v));

const TEXT = { check: isText, expected: 'a string that is not empty' };
// GridForge saves `starts-with` on a number column with a number.
const STARTS_WITH = { check: anyOf(isText, isNumber), expected: TEXT.expected };
const EQUALITY = {
  check: anyOf(isText, isNumber, isBoolean),
  expected: 'a string that is not empty, a number, true or false',
};
const NUMBER = { check: isNumber, expected: 'a number' };
const DATE = {
  check: anyOf(isDay, isDateTime, isTime),
  expected: 'an ISO-8601 date (YYYY-MM-DD), date and time, or time (HH:mm)',
};
const RANGE = {
  check: anyOf(isPairOf(isNumber), isPairOf(isDay), isPairOf(isDateTime), isPairOf(isTime)),
  expected:
    'an array of two numbers, or of two dates, dates with a time, or times in the same form',
};
const IGNORED = { check: () => true, expected: '' };
const CUSTOM = {
  check: anyOf(
    isString,
    isNumber,
    isBoolean,
    (v) => v === null,
    isPairOf(anyOf(isString, isNumber, (v) => v === null))
  ),
  expected: 'a string, a number, true, false, null, or an array of two of them',
};

const VALUE_RULES = new Map([
  ['contains', TEXT],
  ['not-contains', TEXT],
  ['starts-with', STARTS_WITH],
  ['ends-with', TEXT],
  ['equals', EQUALITY],
  ['not-equals', EQUALITY],
  ['gt', NUMBER],
  ['gte', NUMBER],
  ['lt', NUMBER],
  ['lte', NUMBER],
  ['between', RANGE],
  ['before', DATE],
  ['after', DATE],
  ['is-empty', IGNORED],
  ['is-not-empty', IGNORED],
]);

export interface ValidateFilterOptions {
  /** The fields of the rows, as given to `filterRows`. */
  readonly fields?: readonly Pick<FieldDef, 'name' | 'type'>[];
}

/**
 * Checks a parsed JSON filter and returns the filter tree, ready to evaluate. With `fields`, it also
 * refuses a date that does not exist in `equals` and `not-equals` on a date field, a text operator or a
 * number check on a date field, `before`, `after` or a `between` of dates on a text or select field, and
 * an `equals` or `not-equals` value of only whitespace on a number, date or yes/no field.
 *
 * Accepts a bare tree or the envelope `{ version: 1, filter }`. In the returned tree the old
 * `columnId` is renamed to `field`, and a number given to `starts-with` becomes a string. Operators
 * that are not built in are accepted, whether or not they are registered here. Never throws for
 * parsed JSON; `errors` lists every problem found.
 */
export function validateFilter(
  json: unknown,
  { fields = [] }: ValidateFilterOptions = {}
): FilterValidationResult {
  const types = new Map<unknown, FieldDef['type']>(fields.map((f) => [f.name, f.type]));
  const errors: FilterValidationError[] = [];
  const fail = (path: string, message: string): null => {
    errors.push({ path, message });
    return null;
  };

  const checkKeys = (node: JsonObject, allowed: readonly string[], path: string): void => {
    for (const key of Object.keys(node)) {
      if (!allowed.includes(key)) {
        // JSON Pointer escaping: `~` is `~0`, `/` is `~1`.
        const token = key.replace(/~/g, '~0').replace(/\//g, '~1');
        fail(`${path}/${token}`, `Unknown property "${key}".`);
      }
    }
  };
  const checkFlag = (node: JsonObject, key: string, path: string): void => {
    if (node[key] !== undefined && !isBoolean(node[key])) {
      fail(`${path}/${key}`, `"${key}" must be true or false.`);
    }
  };

  const readNode = (node: unknown, path: string, depth: number): FilterExpression | null => {
    if (!isObject(node)) return fail(path, 'Expected a group or a condition object.');
    if (node.type === 'filter') return readCondition(node, path);
    if (node.type !== 'and' && node.type !== 'or') {
      return fail(`${path}/type`, '"type" must be "and", "or" or "filter".');
    }
    if (depth > MAX_DEPTH) return fail(path, `Groups are nested more than ${MAX_DEPTH} deep.`);
    checkKeys(node, ['type', 'not', 'children'], path);
    checkFlag(node, 'not', path);
    if (!Array.isArray(node.children)) {
      return fail(`${path}/children`, '"children" must be an array.');
    }
    const children = node.children.map((c, i) => readNode(c, `${path}/children/${i}`, depth + 1));
    return {
      type: node.type,
      ...(node.not === true && { not: true }),
      // A `null` child always comes with an error, and then the tree is not returned.
      children: children as FilterExpression[],
    };
  };

  const readCondition = (node: JsonObject, path: string): FilterExpression => {
    checkKeys(node, ['type', 'field', 'columnId', 'operator', 'value', 'caseSensitive'], path);
    checkFlag(node, 'caseSensitive', path);

    const fieldKey = node.field === undefined && node.columnId !== undefined ? 'columnId' : 'field';
    const field = node[fieldKey];
    if (node.field !== undefined && node.columnId !== undefined) {
      fail(`${path}/columnId`, 'Use "field" or the old "columnId", not both.');
    }
    if (typeof field !== 'string' || field === '') {
      fail(`${path}/${fieldKey}`, `"${fieldKey}" must be a non-empty string.`);
    }

    const { operator, value } = node;
    const type = types.get(field);
    let rule = CUSTOM;
    if (typeof operator !== 'string' || operator === '') {
      fail(`${path}/operator`, '"operator" must be a non-empty string.');
    } else {
      rule = VALUE_RULES.get(operator) ?? CUSTOM;
      if (value === undefined) {
        fail(`${path}/value`, '"value" is missing.');
      } else if (!rule.check(value)) {
        fail(`${path}/value`, `"${operator}" needs ${rule.expected}.`);
      } else if (type && misfitsField(type, operator, value)) {
        fail(`${path}/operator`, `"${operator}" does not fit a ${type} field.`);
      } else if (type && isBlankForField(type, operator, value)) {
        fail(`${path}/value`, `"${operator}" needs a value on a ${type} field.`);
      } else if (
        rule === EQUALITY &&
        type === 'date' &&
        isString(value) &&
        !isTextOrRealDate(value)
      ) {
        fail(`${path}/value`, `"${operator}" needs a date that exists.`);
      }
    }

    let normalized = value as FilterLeafValue;
    if (rule === IGNORED) normalized = null;
    // Only a number: `String` throws for some objects, and this also runs for a refused value.
    if (rule === STARTS_WITH && isNumber(value)) normalized = String(value);

    return {
      type: 'filter',
      field: field as string,
      operator: operator as string,
      value: normalized,
      ...(node.caseSensitive !== undefined && { caseSensitive: node.caseSensitive as boolean }),
    };
  };

  let tree: unknown = json;
  let path = '';
  // Without `type` and without an envelope property it is a tree that lacks its `type`.
  if (
    isObject(json) &&
    json.type === undefined &&
    (json.version !== undefined || json.filter !== undefined)
  ) {
    checkKeys(json, ['version', 'filter'], '');
    if (json.version !== FILTER_SPEC_VERSION) {
      fail('/version', `"version" must be ${FILTER_SPEC_VERSION}.`);
    }
    tree = json.filter;
    path = '/filter';
  }
  const value = readNode(tree, path, 1);
  return errors.length === 0 && value !== null
    ? { ok: true, value, errors: [] }
    : { ok: false, value: null, errors };
}
