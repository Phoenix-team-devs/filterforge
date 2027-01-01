/**
 * The 15 built-in operator definitions. Registered
 * into `operatorRegistry` at module load.
 *
 * Some operator keys (`equals`, `not-equals`, `between`, `is-empty`,
 * `is-not-empty`) are shared across multiple type axes. We register each key
 * once with the combined axis array — an operator dropdown
 * filters by the field's axis (text / number / date / boolean / universal)
 * and the `applies` predicate dispatches by inspecting the leaf value type at
 * evaluation time.
 */
import type { FilterLeafValue, OperatorDefinition, FieldType } from './types';
import { defineOperator, getOperatorDefinition } from './operatorRegistry';
import { isoWithLatinDigits, parseDateText, parseTypedDateTime } from './typedDateParser';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

function toComparableString(v: unknown, caseSensitive: boolean): string {
  if (v == null) return '';
  const s = String(v);
  return caseSensitive ? s : s.toLowerCase();
}

/** The text of a cell. A cell without a value (`NaN` or an invalid date too) has none. */
function toCellText(cellValue: unknown, caseSensitive: boolean): string {
  return cellIsEmpty(cellValue) ? '' : toComparableString(cellValue, caseSensitive);
}

function toComparableNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '') return Number.NaN;
    const n = Number(trimmed);
    return n;
  }
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  return Number.NaN;
}

/**
 * Strict bare-time-string detector. Two-digit `HH:mm`, optionally
 * `HH:mm:ss`. Does NOT match values containing `-` or `T` (which would
 * indicate an ISO date or datetime).
 */
const TIME_STRING_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Projects an arbitrary cell or leaf value to a "time-of-day ms" value
 * anchored at 1970-01-01 UTC. Used when the comparison axis is time
 * (i.e. one side is a bare `'HH:mm'` string). Accepts:
 * - `Date` instances → extracts local-time HH:mm:ss.
 * - `number` (ms timestamp) → wrap in `Date`, then extract HH:mm:ss.
 * - bare `'HH:mm'` / `'HH:mm:ss'` string → already in the correct form.
 * - ISO date / datetime string → parse via `Date`, then extract HH:mm:ss.
 * Returns `Number.NaN` for null / invalid / empty.
 *
 * NOTE: when given a non-time-bare string AND a ms timestamp, the local
 * timezone determines which HH:mm gets extracted. This matches the cell-
 * display path (which renders via `Intl.DateTimeFormat` in local time)
 * and matches the picker path (which emits local-component HH:mm).
 */
function toTimeOfDayMs(v: unknown): number {
  if (v == null) return Number.NaN;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '') return Number.NaN;
    const m = TIME_STRING_RE.exec(trimmed);
    if (m) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      const ss = m[3] !== undefined ? Number(m[3]) : 0;
      if (hh > 23 || mm > 59 || ss > 59) return Number.NaN;
      return Date.UTC(1970, 0, 1, hh, mm, ss);
    }
    // ISO date/datetime string → parse, then extract local-time HH:mm:ss.
    const parsed = new Date(toComparableDateMs(trimmed));
    if (Number.isNaN(parsed.getTime())) return Number.NaN;
    return Date.UTC(1970, 0, 1, parsed.getHours(), parsed.getMinutes(), parsed.getSeconds());
  }
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return Number.NaN;
    return Date.UTC(1970, 0, 1, v.getHours(), v.getMinutes(), v.getSeconds());
  }
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return Number.NaN;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return Number.NaN;
    return Date.UTC(1970, 0, 1, d.getHours(), d.getMinutes(), d.getSeconds());
  }
  return Number.NaN;
}

/**
 * A cell or filter value as a moment. A date without a time (`YYYY-MM-DD`, `YYYY-MM`, `YYYY`) starts
 * at midnight in the local time zone.
 */
function toComparableDateMs(v: unknown): number {
  if (v == null) return Number.NaN;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '') return Number.NaN;
    // Bare time-string branch: anchor to a fixed UTC reference date so that
    // 'HH:mm' vs 'HH:mm' comparisons are commensurate. Without this branch,
    // `Date.parse('14:30')` returns NaN and every time-axis filter operator
    // silently no-ops (NaN === NaN is false; NaN < NaN is false).
    const m = TIME_STRING_RE.exec(trimmed);
    if (m) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      const ss = m[3] !== undefined ? Number(m[3]) : 0;
      if (hh > 23 || mm > 59 || ss > 59) return Number.NaN;
      // 1970-01-01 UTC anchor — same date for every time-string, so the
      // resulting ms values differ only by time-of-day.
      return Date.UTC(1970, 0, 1, hh, mm, ss);
    }
    // The slice adds the missing month and day: `2026` and `2026-03` start on their first day.
    if (DATE_ONLY_RE.test(trimmed)) {
      return parseDateText(`${`${trimmed}-01-01`.slice(0, 10)}T00:00`);
    }
    return parseDateText(trimmed);
  }
  return Number.NaN;
}

/** A `'text'` or `'select'` field: what is written there is not a date or time. */
function isTextType(type: FieldType | undefined): boolean {
  return type === 'text' || type === 'select';
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_ONLY_RE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
/** An ISO date and time; the groups tell how precise it is. */
const ISO_DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i;

/** The moments a date or time filter value stands for: `09:15` is 09:15:00.000 to 09:15:59.999. */
interface DateRange {
  /** `true` for a time of day, which is compared without the date. */
  time: boolean;
  start: number;
  end: number;
}

type DateOptions = Pick<
  Parameters<OperatorDefinition['applies']>[2],
  'columnFormat' | 'defaultLocale'
>;

/**
 * The display format typed dates are read in; `null` when the field has none. A `display` function
 * owns what the user sees, so only ISO text can be read there.
 */
function typedFormatOf({ columnFormat, defaultLocale }: DateOptions) {
  const type = columnFormat?.type;
  if (!columnFormat || columnFormat.display) return null;
  if (type !== 'date' && type !== 'datetime' && type !== 'time') return null;
  return { ...columnFormat, formatType: type, defaultLocale };
}

/**
 * Reads a filter value at the precision it was written: a day, a minute, a second, or a moment.
 *
 * ISO text is always read. Other text is read in the display format of a date, datetime or time
 * field. Returns `null` for anything else, and for a date or time that does not exist.
 */
function readDateRange(value: unknown, options: DateOptions): DateRange | null {
  const typedFormat = typedFormatOf(options);
  const range = (start: number, length: number, time = false): DateRange | null =>
    Number.isNaN(start) ? null : { time, start, end: start + length - 1 };

  if (typeof value !== 'string') return range(toComparableDateMs(value), 1);
  const text = typedFormat ? isoWithLatinDigits(value.trim(), typedFormat) : value.trim();

  const bareTime = TIME_STRING_RE.exec(text);
  if (bareTime) return range(toTimeOfDayMs(text), bareTime[3] ? 1000 : 60_000, true);

  if (ISO_DAY_RE.test(text)) return dayRange(toComparableDateMs(text));
  const dateTime = ISO_DATE_TIME_RE.exec(text);
  if (dateTime) {
    return range(parseDateText(text), dateTime[2] ? 1 : dateTime[1] ? 1000 : 60_000);
  }

  const typed = typedFormat && parseTypedDateTime(text, typedFormat);
  if (!typed) return null;
  const { day, time } = typed;
  const length = time?.second === undefined ? 60_000 : 1000;
  if (!day) {
    return time
      ? range(Date.UTC(1970, 0, 1, time.hour, time.minute, time.second ?? 0), length, true)
      : null;
  }
  const start = new Date(2000, 0, 1, time?.hour ?? 0, time?.minute ?? 0, time?.second ?? 0);
  start.setFullYear(day.year, day.month - 1, day.day);
  return time ? range(start.getTime(), length) : dayRange(start.getTime());
}

/** The whole day that starts at `start`. A local day can be 23 or 25 hours long. */
function dayRange(start: number): DateRange | null {
  if (Number.isNaN(start)) return null;
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  next.setHours(0, 0, 0, 0); // Where the clocks change at midnight, `start` is 01:00.
  return { time: false, start, end: next.getTime() - 1 };
}

/** `-1` when the cell is before the range, `1` when after, `0` inside, `NaN` when it is no date. */
function compareToRange(cellValue: unknown, range: DateRange): number {
  const cell = range.time ? toTimeOfDayMs(cellValue) : toComparableDateMs(cellValue);
  if (Number.isNaN(cell)) return Number.NaN;
  if (cell < range.start) return -1;
  return cell > range.end ? 1 : 0;
}

/**
 * The range for `before`, `after` and `between`. They also take a year or a month without a day
 * (`2026`, `2026-01`) as its first moment.
 */
function readBound(value: unknown, options: DateOptions): DateRange | null {
  if (typeof value === 'string' && /^\d{4}(?:-\d{2})?$/.test(value.trim())) {
    const start = toComparableDateMs(value);
    return Number.isNaN(start) ? null : { time: false, start, end: start };
  }
  return readDateRange(value, options);
}

function emptyForText(v: FilterLeafValue): boolean {
  return v == null || (typeof v === 'string' && v.length === 0);
}

function emptyForNumber(v: FilterLeafValue): boolean {
  if (v == null) return true;
  if (typeof v === 'number') return Number.isNaN(v);
  if (typeof v === 'string') return v.trim() === '';
  return false;
}

/** Whether one end of a `between` is a number. A `Date` or an ISO date is not. */
function isNumberEnd(end: unknown): boolean {
  if (end instanceof Date) return false;
  if (typeof end === 'string' && /^\d{4}-\d{2}-\d{2}/.test(end)) return false;
  return !Number.isNaN(toComparableNumber(end));
}

/** Dates have no text operators. */
const TEXT_OPERATORS = new Set<string>(['contains', 'not-contains', 'starts-with', 'ends-with']);

/** Nor number comparisons. */
const NUMBER_OPERATORS = new Set<string>(['gt', 'gte', 'lt', 'lte']);

/**
 * Whether a condition does not fit the type of its field: a text operator or a number check on a date
 * field, or a date or time check on a text or select field. A `between` of numbers is a number check.
 */
export function misfitsField(type: FieldType, operator: string, value: unknown): boolean {
  if (type === 'date') {
    if (operator === 'between')
      return Array.isArray(value) && value.every((v) => typeof v === 'number');
    return TEXT_OPERATORS.has(operator) || NUMBER_OPERATORS.has(operator);
  }
  if (type !== 'text' && type !== 'select') return false;
  if (operator === 'before' || operator === 'after') return true;
  return operator === 'between' && Array.isArray(value) && !value.every(isNumberEnd);
}

/**
 * Whether an `equals` or `not-equals` value is only whitespace on a number, date or yes/no field.
 * Such a field reads it as empty, so it is no value to compare with.
 */
export function isBlankForField(type: FieldType, operator: string, value: unknown): boolean {
  if (isTextType(type) || (operator !== 'equals' && operator !== 'not-equals')) return false;
  return typeof value === 'string' && value.trim() === '';
}

/** A range is empty until both ends have a value. */
function emptyForRange(v: FilterLeafValue): boolean {
  if (!Array.isArray(v) || v.length !== 2) return true;
  return v.some((end: unknown) =>
    end instanceof Date ? Number.isNaN(end.getTime()) : emptyForNumber(end as FilterLeafValue)
  );
}

/**
 * Universal "is this leaf value empty for any operator domain" predicate —
 * used by `is-empty` / `is-not-empty` definitions which ignore the value
 * field.
 */
function alwaysActive(_v: FilterLeafValue): boolean {
  return false;
}

/* ------------------------------------------------------------------ */
/* Text operators (case-sensitive aware)                               */
/* ------------------------------------------------------------------ */

const containsOp: OperatorDefinition = {
  key: 'contains',
  label: 'Contains',
  appliesToTypes: ['text'],
  valueInputKind: 'text',
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: emptyForText,
  applies: (cellValue, leafValue, { caseSensitive }) => {
    const haystack = toCellText(cellValue, caseSensitive);
    const needle = toComparableString(leafValue, caseSensitive);
    if (needle.length === 0) return true;
    return haystack.includes(needle);
  },
};

const notContainsOp: OperatorDefinition = {
  key: 'not-contains',
  label: 'Does not contain',
  appliesToTypes: ['text'],
  valueInputKind: 'text',
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: emptyForText,
  applies: (cellValue, leafValue, { caseSensitive }) => {
    const haystack = toCellText(cellValue, caseSensitive);
    const needle = toComparableString(leafValue, caseSensitive);
    if (needle.length === 0) return true;
    return !haystack.includes(needle);
  },
};

/**
 * `startsWith` applies to the text and number axes.
 *
 * Per-axis coercion contract:
 *
 * - **Text axis (default branch).** The cell goes through `toCellText(...)` and the needle through
 *   `toComparableString(...)`, so the `caseSensitive` flag is honored.
 *   `"".startsWith(anything)` semantics — an empty needle matches every row,
 *   preserving the existing "filter-not-yet-typed" affordance.
 *
 * - **Number axis.** The raw cell value is a JS `number` (raw accessor
 *   value, not the formatted display). Coerce via `String(cellValue)` to
 *   its digit-string form (`"25"` for `25`, `"-5"` for `-5`, `"1.5"` for
 *   `1.5`). The needle is the user-typed value coerced symmetrically.
 *   Negative-number predictability: typing `5` does NOT match `-5` because
 *   `"-5".startsWith("5")` is `false`.
 *
 * Not offered on date fields: a `Date` matches only an empty needle.
 */
const startsWithOp: OperatorDefinition = {
  key: 'starts-with',
  label: 'Starts with',
  appliesToTypes: ['text', 'number'],
  valueInputKind: 'text',
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: emptyForText,
  applies: (cellValue, leafValue, { caseSensitive }) => {
    if (cellValue instanceof Date) return leafValue == null || leafValue === '';
    // Number axis: `String(n)` for both sides. `caseSensitive` is
    // meaningless for digit strings but harmless to honor.
    if (typeof cellValue === 'number') {
      if (Number.isNaN(cellValue)) return false;
      const haystack = String(cellValue);
      const needle = leafValue == null ? '' : String(leafValue);
      if (needle.length === 0) return true;
      return haystack.startsWith(needle);
    }
    // Text axis (default — preserves existing behavior).
    const haystack = toCellText(cellValue, caseSensitive);
    const needle = toComparableString(leafValue, caseSensitive);
    if (needle.length === 0) return true;
    return haystack.startsWith(needle);
  },
};

const endsWithOp: OperatorDefinition = {
  key: 'ends-with',
  label: 'Ends with',
  appliesToTypes: ['text'],
  valueInputKind: 'text',
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: emptyForText,
  applies: (cellValue, leafValue, { caseSensitive }) => {
    const haystack = toCellText(cellValue, caseSensitive);
    const needle = toComparableString(leafValue, caseSensitive);
    if (needle.length === 0) return true;
    return haystack.endsWith(needle);
  },
};

/* ------------------------------------------------------------------ */
/* Shared equality operators (text + number + date + boolean)          */
/* ------------------------------------------------------------------ */

const equalsOp: OperatorDefinition = {
  key: 'equals',
  label: 'Equals',
  appliesToTypes: ['text', 'number', 'date', 'boolean'],
  valueInputKind: 'text', // The UI dispatcher chooses the input via field type.
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: (leafValue) => {
    if (typeof leafValue === 'boolean') return false;
    if (typeof leafValue === 'number') return Number.isNaN(leafValue);
    if (leafValue instanceof Date) return Number.isNaN(leafValue.getTime());
    return emptyForText(leafValue);
  },
  applies: (cellValue, leafValue, opts) => {
    const { caseSensitive, fieldType, strictMatching, ...options } = opts;
    // Boolean dispatch.
    if (typeof leafValue === 'boolean') {
      if (cellValue == null) return false;
      // Coerce common boolean string forms.
      if (typeof cellValue === 'boolean') return cellValue === leafValue;
      if (strictMatching) return false;
      if (typeof cellValue === 'number') {
        if (Number.isNaN(cellValue)) return false;
        return (cellValue !== 0) === leafValue;
      }
      if (typeof cellValue === 'string') {
        const s = cellValue.trim().toLowerCase();
        const truthy = s === 'true' || s === '1' || s === 'yes';
        const falsy = s === 'false' || s === '0' || s === 'no';
        if (truthy) return leafValue === true;
        if (falsy) return leafValue === false;
        return false;
      }
      return false;
    }
    // Numeric dispatch.
    if (typeof leafValue === 'number') {
      if (strictMatching) return cellValue === leafValue;
      const a = toComparableNumber(cellValue);
      if (Number.isNaN(a) || Number.isNaN(leafValue)) return false;
      return a === leafValue;
    }
    // Date dispatch (Date instance).
    if (leafValue instanceof Date) {
      if (strictMatching && !(cellValue instanceof Date)) return false;
      const a = toComparableDateMs(cellValue);
      const b = leafValue.getTime();
      if (Number.isNaN(a) || Number.isNaN(b)) return false;
      return a === b;
    }
    // Text dispatch (string or null).
    const lvStr = leafValue == null ? '' : String(leafValue);
    // Only a date field holds dates and times. Any other field compares what is written, as does a
    // value that is not a date or time (`'90:00'`). With no type and no field list, the type is unknown.
    // Strict: a `Date` cell is a date; text is compared as written.
    const holdsDates = fieldType
      ? fieldType === 'date'
      : !(opts as { undeclared?: boolean }).undeclared;
    if (holdsDates && (!strictMatching || cellValue instanceof Date)) {
      const range = readDateRange(lvStr, options);
      const side = range ? compareToRange(cellValue, range) : Number.NaN;
      if (!Number.isNaN(side)) return side === 0;
    }
    if (strictMatching && typeof cellValue !== 'string') return false;
    const haystack = toCellText(cellValue, caseSensitive);
    const needle = toComparableString(lvStr, caseSensitive);
    return haystack === needle;
  },
};

const notEqualsOp: OperatorDefinition = {
  key: 'not-equals',
  label: 'Does not equal',
  appliesToTypes: ['text', 'number', 'date', 'boolean'],
  valueInputKind: 'text',
  caseSensitive: true,
  ignoresValue: false,
  isValueEmpty: equalsOp.isValueEmpty,
  applies: (cellValue, leafValue, opts) => !equalsOp.applies(cellValue, leafValue, opts),
};

/* ------------------------------------------------------------------ */
/* Numeric operators                                                   */
/* ------------------------------------------------------------------ */

const gtOp: OperatorDefinition = {
  key: 'gt',
  label: 'Greater than',
  appliesToTypes: ['number'],
  valueInputKind: 'number',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: emptyForNumber,
  applies: (cellValue, leafValue) => {
    const a = toComparableNumber(cellValue);
    const b = toComparableNumber(leafValue);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a > b;
  },
};

const gteOp: OperatorDefinition = {
  key: 'gte',
  label: 'Greater than or equal to',
  appliesToTypes: ['number'],
  valueInputKind: 'number',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: emptyForNumber,
  applies: (cellValue, leafValue) => {
    const a = toComparableNumber(cellValue);
    const b = toComparableNumber(leafValue);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a >= b;
  },
};

const ltOp: OperatorDefinition = {
  key: 'lt',
  label: 'Less than',
  appliesToTypes: ['number'],
  valueInputKind: 'number',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: emptyForNumber,
  applies: (cellValue, leafValue) => {
    const a = toComparableNumber(cellValue);
    const b = toComparableNumber(leafValue);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a < b;
  },
};

const lteOp: OperatorDefinition = {
  key: 'lte',
  label: 'Less than or equal to',
  appliesToTypes: ['number'],
  valueInputKind: 'number',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: emptyForNumber,
  applies: (cellValue, leafValue) => {
    const a = toComparableNumber(cellValue);
    const b = toComparableNumber(leafValue);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a <= b;
  },
};

const betweenOp: OperatorDefinition = {
  key: 'between',
  label: 'Between',
  appliesToTypes: ['number', 'date'],
  valueInputKind: 'range-number',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: emptyForRange,
  applies: (cellValue, leafValue, options) => {
    if (!Array.isArray(leafValue) || leafValue.length !== 2) return false;
    const [rawA, rawB] = leafValue as readonly [unknown, unknown];
    // Text in a field that shows dates is never a number: `01152026`.
    const datesOnly =
      typeof rawA === 'string' && typeof rawB === 'string' && typedFormatOf(options) !== null;
    // Try numeric pair first; if both convert cleanly, use numeric semantics.
    if (!datesOnly && isNumberEnd(rawA) && isNumberEnd(rawB)) {
      const nA = toComparableNumber(rawA);
      const nB = toComparableNumber(rawB);
      const cell = toComparableNumber(cellValue);
      if (Number.isNaN(cell)) return false;
      const lo = Math.min(nA, nB);
      const hi = Math.max(nA, nB);
      return cell >= lo && cell <= hi;
    }
    // Date pair: from the first moment of the earlier end to the last moment of the later one.
    // Never on a text field: what is written there is not a date.
    if (isTextType(options.fieldType)) return false;
    const a = readBound(rawA, options);
    const b = readBound(rawB, options);
    if (!a || !b || a.time !== b.time) return false;
    const both = { ...a, start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
    return compareToRange(cellValue, both) === 0;
  },
};

/* ------------------------------------------------------------------ */
/* Date operators                                                      */
/* ------------------------------------------------------------------ */

const beforeOp: OperatorDefinition = {
  key: 'before',
  label: 'Before',
  appliesToTypes: ['date'],
  valueInputKind: 'date',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: (leafValue) => {
    if (leafValue == null) return true;
    if (leafValue instanceof Date) return Number.isNaN(leafValue.getTime());
    if (typeof leafValue === 'string') return leafValue.trim() === '';
    return false;
  },
  applies: (cellValue, leafValue, options) => {
    if (isTextType(options.fieldType)) return false;
    const range = readBound(leafValue, options);
    return range !== null && compareToRange(cellValue, range) < 0;
  },
};

const afterOp: OperatorDefinition = {
  key: 'after',
  label: 'After',
  appliesToTypes: ['date'],
  valueInputKind: 'date',
  caseSensitive: false,
  ignoresValue: false,
  isValueEmpty: beforeOp.isValueEmpty,
  applies: (cellValue, leafValue, options) => {
    if (isTextType(options.fieldType)) return false;
    const range = readBound(leafValue, options);
    return range !== null && compareToRange(cellValue, range) > 0;
  },
};

/* ------------------------------------------------------------------ */
/* Universal empty-axis operators                                      */
/* ------------------------------------------------------------------ */

/** Text with only whitespace is a value, except in a number, date or yes/no field. */
function cellIsEmpty(cellValue: unknown, fieldType?: FieldType): boolean {
  if (cellValue == null) return true;
  const blankIsEmpty = fieldType !== undefined && !isTextType(fieldType);
  if (typeof cellValue === 'string') return (blankIsEmpty ? cellValue.trim() : cellValue) === '';
  if (typeof cellValue === 'number') return Number.isNaN(cellValue);
  if (cellValue instanceof Date) return Number.isNaN(cellValue.getTime());
  return false;
}

const isEmptyOp: OperatorDefinition = {
  key: 'is-empty',
  label: 'Is empty',
  appliesToTypes: ['universal'],
  valueInputKind: 'none',
  caseSensitive: false,
  ignoresValue: true,
  isValueEmpty: alwaysActive,
  applies: (cellValue, _leafValue, { fieldType }) => cellIsEmpty(cellValue, fieldType),
};

const isNotEmptyOp: OperatorDefinition = {
  key: 'is-not-empty',
  label: 'Is not empty',
  appliesToTypes: ['universal'],
  valueInputKind: 'none',
  caseSensitive: false,
  ignoresValue: true,
  isValueEmpty: alwaysActive,
  applies: (cellValue, _leafValue, { fieldType }) => !cellIsEmpty(cellValue, fieldType),
};

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

const BUILTINS: readonly OperatorDefinition[] = [
  // text
  containsOp,
  notContainsOp,
  startsWithOp,
  endsWithOp,
  // shared equality
  equalsOp,
  notEqualsOp,
  // number
  gtOp,
  gteOp,
  ltOp,
  lteOp,
  // between (number + date)
  betweenOp,
  // date
  beforeOp,
  afterOp,
  // universal empty-axis
  isEmptyOp,
  isNotEmptyOp,
];

/**
 * Registers every built-in into the registry. Called at module load. Skips keys that are already
 * there, so a second copy of this package does not throw at import.
 */
export function registerBuiltinOperators(): void {
  for (const op of BUILTINS) {
    if (!getOperatorDefinition(op.key)) defineOperator(op);
  }
}

// Side-effect registration at module load, so the registry is populated before any consumer code
// runs.
registerBuiltinOperators();
