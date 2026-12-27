/**
 * Reads the dates and times of a filter: ISO text, and text typed the way the field shows it.
 */
import {
  getDisplayDateFormatter,
  type ResolveDisplayDateFormatInput,
} from '../formatting/displayDateFormat';

/* ------------------------------------------------------------------ */
/* ISO text                                                            */
/* ------------------------------------------------------------------ */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** Midnight UTC of a day of the Gregorian calendar, or `NaN` when the day does not exist. */
function utcDay(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day); // `Date.UTC` reads the years 0-99 as 1900-1999.
  const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists ? date.getTime() : Number.NaN;
}

/**
 * `Date.parse`, but `NaN` for text that starts with a day that does not exist: engines read
 * `2026-02-30` as 2 March.
 */
export function parseDateText(text: string): number {
  const iso = ISO_DAY.exec(text);
  if (iso && Number.isNaN(utcDay(Number(iso[1]), Number(iso[2]), Number(iso[3])))) {
    return Number.NaN;
  }
  return Date.parse(text);
}

/* ------------------------------------------------------------------ */
/* Text in the field's display format                                  */
/* ------------------------------------------------------------------ */

/** What was typed: a day of the Gregorian calendar, a time of day, or both. */
export interface TypedDateTime {
  day?: { year: number; month: number; day: number };
  time?: { hour: number; minute: number; second?: number };
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const DATE_STYLES = ['short', 'medium', 'long', 'full'] as const;

/** Digits of any script as `0`-`9`. */
function toLatinDigits(text: string): string {
  return text.replace(/(?![0-9])\p{Nd}/gu, (digit) => {
    // Unicode keeps the ten digits of a script together, in order.
    let value = 0;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(digit.codePointAt(0)! - value - 1))) value++;
    return String(value % 10);
  });
}

/** Latin digits, no invisible marks, one kind of space, lower case. */
const normalize = (text: string): string =>
  toLatinDigits(text.normalize('NFKC').replace(/\p{Cf}/gu, '')).toLowerCase();

/**
 * ISO text typed in the field's own digits, with Latin digits. A date stays as it is in a field with
 * another calendar: there `۱۴۰۴-۱۲-۱۴` is a day of that calendar. A year of a Persian field that is
 * far ahead of its calendar, as in `۲۰۲۶-۰۳-۰۵`, is an ISO year.
 */
export function isoWithLatinDigits(text: string, input: ResolveDisplayDateFormatInput): string {
  const latin = toLatinDigits(text);
  if (latin === text || /^\d{2}:/.test(latin)) return latin;
  const { calendar } = getDisplayDateFormatter(input).resolvedOptions();
  const isoYear = calendar === 'persian' && Number.parseInt(latin, 10) > 1700;
  return calendar === 'gregory' || isoYear ? latin : text;
}

const WORD = /[\p{L}\p{M}]+/gu;
const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? [];
const wordsIn = (text: string): string[] => text.match(WORD) ?? [];
/** Whether the words of `phrase` stand next to each other in `words`. */
const hasPhrase = (words: readonly string[], phrase: readonly string[]): boolean =>
  ` ${words.join(' ')} `.includes(` ${phrase.join(' ')} `);

type Parts = readonly Intl.DateTimeFormatPart[];
const textOf = (parts: Parts, type: Intl.DateTimeFormatPartTypes): string =>
  normalize(parts.find((p) => p.type === type)?.value ?? '');

/** The month name with whatever the format attaches to it: Hebrew shows `במאי`, not `מאי`. */
function monthWithAffixes(parts: Parts): string[] {
  let text = '';
  let from = 0;
  let to = 0;
  for (const { type, value } of parts) {
    if (type === 'month') from = text.length;
    text += normalize(value);
    if (type === 'month') to = text.length;
  }
  return [...text.matchAll(WORD)]
    .filter((m) => m.index! < to && m.index! + m[0].length > from)
    .map((m) => m[0]);
}

/**
 * Finds the day that `format` shows with this day, month and year, as midnight UTC. Going through
 * the format covers month names and other calendars, and never finds a day that does not exist.
 *
 * Known limit: calendars that need an era (Japanese, Minguo) or letters as digits (Hebrew) are not
 * read; ISO dates work there.
 */
function findDay(
  format: Intl.DateTimeFormat,
  typed: { year: string; month?: string; day: string },
  words: readonly string[]
): number | undefined {
  const { locale } = format.resolvedOptions();
  // `format` itself can show a year as two digits.
  const long = getDisplayDateFormatter({ formatType: 'date', dateStyle: 'long', locale }, 'UTC');
  const yearOf = (ms: number) => Number(textOf(long.formatToParts(ms), 'year'));

  const start = utcDay(2000, 1, 1);
  const century = Math.floor(yearOf(start) / 100) * 100;
  // Two digits mean a year from 1950 to 2049, as in Chrome's `Date.parse`.
  const short = typed.year.length === 2;
  const years = short
    ? [-100, 0, 100].map((shift) => century + shift + Number(typed.year))
    : [Number(typed.year)];

  for (const year of years) {
    // Step to the year. Its length depends on the calendar, so correct the step a few times.
    let near = start;
    for (let i = 0; i < 20 && yearOf(near) !== year; i++) {
      near += Math.round((year - yearOf(near)) * 365.2425) * DAY_MS;
      if (!(Math.abs(near) < 8e15)) return undefined;
    }
    for (let shift = -400; shift <= 400; shift++) {
      const ms = near + shift * DAY_MS;
      const parts = format.formatToParts(ms);
      if (Number(textOf(parts, 'day')) !== Number(typed.day)) continue;
      const month = textOf(parts, 'month');
      const sameMonth =
        typed.month === undefined
          ? hasPhrase(words, wordsIn(month)) || hasPhrase(words, monthWithAffixes(parts))
          : Number(numbersIn(month)[0]) === Number(typed.month);
      if (!sameMonth || yearOf(ms) !== year) continue;
      const gregorian = new Date(ms).getUTCFullYear();
      if (!short || (gregorian >= 1950 && gregorian <= 2049)) return ms;
    }
  }
  return undefined;
}

/** Reads hour, minute and second, with the AM or PM of the field's language when it was typed. */
function readTime(
  numbers: readonly string[],
  words: readonly string[],
  input: ResolveDisplayDateFormatInput
): TypedDateTime['time'] {
  if (numbers.length !== 2 && numbers.length !== 3) return undefined;
  const own = getDisplayDateFormatter({ ...input, formatType: 'time' }, 'UTC');
  // `9:5` is not finished, unless the field shows minutes like that (Korean: `9시 5분`).
  const least = textOf(own.formatToParts(0), 'minute').length;
  if (numbers.some((n, i) => n.length > 2 || (i > 0 && n.length < least))) return undefined;
  const [hour, minute, second] = numbers.map(Number);
  if (minute > 59 || (second ?? 0) > 59) return undefined;

  for (const clock of [own, twelveHourClock(input)]) {
    for (let h = 0; h < 24; h++) {
      const parts = clock.formatToParts(h * HOUR_MS);
      const period = wordsIn(textOf(parts, 'dayPeriod'));
      if (period.length > 0 && hasPhrase(words, period) && Number(textOf(parts, 'hour')) === hour) {
        return { hour: h, minute, second };
      }
    }
  }
  if (hour === 24 && input.hourCycle === 'h24') return { hour: 0, minute, second };
  return hour < 24 ? { hour, minute, second } : undefined;
}

const twelveHourClock = (input: ResolveDisplayDateFormatInput) =>
  getDisplayDateFormatter({ ...input, formatType: 'time', hourCycle: 'h12' }, 'UTC');

function readTyped(typed: string, input: ResolveDisplayDateFormatInput): TypedDateTime | undefined {
  let text = normalize(typed);
  // An era or a time zone the field shows can hold digits that are no part of the value: `GMT+4`.
  for (const month of [0, 6]) {
    const parts = getDisplayDateFormatter(input).formatToParts(new Date(2026, month, 1));
    for (const type of ['era', 'timeZoneName'] as const)
      text = text.replace(textOf(parts, type), ' ');
  }
  const words = wordsIn(text);
  const numbers = numbersIn(text);

  /** Refuses a value with a word the field would not show for it. */
  const checked = (value: TypedDateTime, ...shown: string[]): TypedDateTime | undefined => {
    const { day = { year: 2000, month: 1, day: 1 }, time } = value;
    const moment = new Date(day.year, day.month - 1, day.day, time?.hour ?? 0, time?.minute ?? 0);
    shown.push(getDisplayDateFormatter(input).format(moment));
    if (time) shown.push(twelveHourClock(input).format(time.hour * HOUR_MS));
    const known = new Set(shown.flatMap((s) => wordsIn(normalize(s))));
    return words.every((word) => known.has(word)) ? value : undefined;
  };

  if (input.formatType === 'time') {
    const time = readTime(numbers, words, input);
    return time && checked({ time });
  }

  const hasTime = input.formatType === 'datetime';
  const fieldParts = getDisplayDateFormatter(input).formatToParts(0);
  const at = (type: 'hour' | 'day') => fieldParts.findIndex((p) => p.type === type);
  const timeFirst = hasTime && at('hour') < at('day'); // Vietnamese: `14:05 5/3/26`

  // The field's own style first, then the other ways its language writes a date.
  for (const dateStyle of new Set([input.dateStyle ?? 'short', ...DATE_STYLES])) {
    const format = getDisplayDateFormatter({ ...input, formatType: 'date', dateStyle }, 'UTC');
    const parts = format.formatToParts(0);
    const named = numbersIn(textOf(parts, 'month')).length === 0;
    const order = parts
      .map((p) => p.type)
      .filter((t) => t === 'year' || t === 'day' || (t === 'month' && !named));

    // `12252026`: the separators can be left out.
    const digits = /^\d{8}$/.test(text.trim()) && order.length === 3 ? text.trim() : '';
    let from = 0;
    const all = digits
      ? order.map((t) => digits.slice(from, (from += t === 'year' ? 4 : 2)))
      : numbers;

    const timeCount = all.length - order.length;
    if (timeCount !== 0 && !(hasTime && (timeCount === 2 || timeCount === 3))) continue;
    const dateNumbers = timeFirst ? all.slice(timeCount) : all.slice(0, order.length);
    const timeNumbers = timeFirst ? all.slice(0, timeCount) : all.slice(order.length);

    const numberOf = (t: (typeof order)[number]): string | undefined =>
      dateNumbers[order.indexOf(t)];
    const [year, month, day] = [numberOf('year'), numberOf('month'), numberOf('day')];
    if (!year || !day || (year.length !== 2 && year.length !== 4)) continue;
    if (day.length > 2 || (month ?? '').length > 2) continue;

    const time = timeCount > 0 ? readTime(timeNumbers, words, input) : undefined;
    if (timeCount > 0 && !time) continue;
    const ms = findDay(format, { year, month, day }, words);
    if (ms === undefined) continue;

    const date = new Date(ms);
    const value = checked(
      {
        day: {
          year: date.getUTCFullYear(),
          month: date.getUTCMonth() + 1,
          day: date.getUTCDate(),
        },
        time,
      },
      format.format(ms),
      textOf(format.formatToParts(ms), 'month'),
      getDisplayDateFormatter({ ...input, formatType: 'date', dateStyle: 'full' }).format(
        new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
      )
    );
    if (value) return value;
  }
  return undefined;
}

// The operators ask for the same text once per row.
const typedCache = new Map<string, TypedDateTime | undefined>();

/**
 * Reads a complete date, time, or both, typed the way the field shows it: its order, month names,
 * digits and calendar. `undefined` when it is not complete, not in that format or does not exist.
 */
export function parseTypedDateTime(
  typed: string,
  input: ResolveDisplayDateFormatInput
): TypedDateTime | undefined {
  const { formatType, locale, defaultLocale, dateStyle, timeStyle, hour12, hourCycle } = input;
  const key = JSON.stringify([
    typed,
    formatType,
    locale ?? defaultLocale,
    dateStyle,
    timeStyle,
    hour12,
    hourCycle,
  ]);
  if (!typedCache.has(key)) {
    if (typedCache.size >= 10_000) typedCache.clear();
    typedCache.set(key, readTyped(typed, input));
  }
  return typedCache.get(key);
}

/* ------------------------------------------------------------------ */
/* A complete date against a format token string, for date inputs       */
/* ------------------------------------------------------------------ */

/*
 * Token vocabulary of a display format, as `resolveDisplayDateFormat` produces it:
 * - `yyyy` / `YYYY`: year. `MM` / `M`: month. `dd` / `DD` / `d` / `D`: day.
 * - Any non-alphanumeric character is a separator.
 */

/** Token kinds recognized inside a `displayFormat` string. */
type TokenKind = 'year' | 'month' | 'day' | 'separator';

interface FormatToken {
  kind: TokenKind;
  /** Expected length in digits (4 for year; 2 for `MM`/`DD`; 1-2 for `M`/`D`). */
  length: number;
  /** Whether single-digit values are auto-padded to 2 digits (always `true` for `MM`/`DD`; never for `M`/`D`). */
  zeroPadded: boolean;
}

/**
 * Tokenizes a `displayFormat` string into year / month / day / separator
 * components. Case-insensitive on alpha tokens.
 *
 * Examples:
 * - `'MM/dd/yyyy'` → `[MM, '/', DD, '/', YYYY]`
 * - `'dd.MM.yyyy'` → `[DD, '.', MM, '.', YYYY]`
 * - `'yyyy-MM-dd'` → `[YYYY, '-', MM, '-', DD]`
 */
function tokenizeFormat(displayFormat: string): FormatToken[] {
  const tokens: FormatToken[] = [];
  let i = 0;
  while (i < displayFormat.length) {
    const ch = displayFormat[i];
    const lower = ch.toLowerCase();
    // Year: `yyyy` / `YYYY`. Walk while the char matches `y` (case-insens).
    if (lower === 'y') {
      while (i < displayFormat.length && displayFormat[i].toLowerCase() === 'y') {
        i++;
      }
      // Only 4-digit year is supported by the parser. 2-digit year (`yy`)
      // is not in any built-in locale; falls back to 4-digit semantics.
      tokens.push({ kind: 'year', length: 4, zeroPadded: false });
      continue;
    }
    // Month: `M` / `MM` / `MMM` / `MMMM`. The parser only handles numeric
    // months (`M` / `MM`); named months (`MMM` / `MMMM`) are non-numeric
    // and cannot be matched against typed digits — treated as a literal
    // separator that consumes whatever the user typed for that position
    // (effectively skipping that component for partial-date matching).
    if (ch === 'M') {
      let len = 0;
      while (i < displayFormat.length && displayFormat[i] === 'M') {
        len++;
        i++;
      }
      if (len <= 2) {
        tokens.push({ kind: 'month', length: 2, zeroPadded: len === 2 });
      } else {
        // Named-month token (MMM / MMMM). Skip — the parser cannot match
        // typed digits against a localized name. Treat as no-op.
        // (No token pushed; the next iteration consumes the next char.)
      }
      continue;
    }
    // Day: `D` / `DD` / `d` / `dd`.
    if (lower === 'd') {
      let len = 0;
      while (i < displayFormat.length && displayFormat[i].toLowerCase() === 'd') {
        len++;
        i++;
      }
      tokens.push({ kind: 'day', length: 2, zeroPadded: len === 2 });
      continue;
    }
    // Alpha char (other than y/M/d): part of an unknown token (e.g. weekday,
    // hour). Skip over the run of identical alpha chars.
    if (/[A-Za-z]/.test(ch)) {
      const runChar = ch;
      while (i < displayFormat.length && displayFormat[i] === runChar) {
        i++;
      }
      continue;
    }
    // Quoted literal (e.g. date-fns escapes `'T'` for the T in ISO datetime).
    // Consume until the next quote.
    if (ch === "'") {
      i++; // skip opening quote
      while (i < displayFormat.length && displayFormat[i] !== "'") {
        i++;
      }
      if (i < displayFormat.length) i++; // skip closing quote
      continue;
    }
    // Anything else (`/`, `-`, `.`, ` `, etc.) is a literal separator.
    tokens.push({ kind: 'separator', length: 1, zeroPadded: false });
    i++;
  }
  return tokens;
}

/**
 * Walk the typed string against the tokenized format, consuming digits into
 * year / month / day components. Returns `null` if the typed string contains no
 * recognizable digits at all (garbage input). The caller checks the ranges.
 *
 * Lenient-separator policy: separator-elision is
 * supported. Typing `0919` against `MM/DD/YYYY` is consumed as
 * `MM=09, DD=19`. A separator character in the typed string is treated as
 * "advance past current token", regardless of which separator the format
 * expects at that position.
 */
function walkTyped(
  typed: string,
  tokens: readonly FormatToken[]
): { year?: string; month?: string; day?: string } | null {
  const numericTokens = tokens.filter((t) => t.kind !== 'separator');
  if (numericTokens.length === 0) return null;

  // Trim — leading/trailing whitespace is not part of any component.
  const input = typed.trim();
  if (input.length === 0) return {/* empty — matches all */};

  let typedIdx = 0;
  let tokIdx = 0;
  // Per-component digit buffer.
  const buffers: { [K in 'year' | 'month' | 'day']?: string } = {};
  // Tracks whether the previous character caused an auto-advance (buffer
  // filled to expected length, tokIdx already bumped). Used to distinguish
  // a separator that follows an auto-advance (consume without bumping
  // tokIdx — Bug A) from a separator that skips an entirely empty
  // component (do bump tokIdx — e.g., `xyz123` test where alpha is
  // treated as separator-advance before any digits).
  let justAutoAdvanced = false;

  while (typedIdx < input.length && tokIdx < numericTokens.length) {
    const tok = numericTokens[tokIdx];
    const ch = input[typedIdx];

    if (/\d/.test(ch)) {
      // Consume the digit into the current token's buffer.
      const key = tok.kind as 'year' | 'month' | 'day';
      const buf = (buffers[key] ?? '') + ch;
      buffers[key] = buf;
      typedIdx++;
      // Component-fills (auto-advance) when buffer length reaches the
      // expected length of THIS component. For year, that's always 4.
      // For zero-padded month / day, that's 2. For single-digit month / day
      // (`M` / `D`), the next token's start (a separator in the typed
      // string) triggers advance — we don't auto-advance after 1 digit
      // because the user might type `12` for month or `31` for day.
      if (buf.length >= tok.length) {
        tokIdx++;
        justAutoAdvanced = true;
      } else {
        justAutoAdvanced = false;
      }
    } else {
      // Non-digit in typed string. Lenient policy:
      // - If the separator follows an auto-advance (Bug A), consume it
      //   without bumping tokIdx (the previous component already advanced
      //   the cursor; the separator is structurally redundant).
      // - Otherwise (separator after partial-fill OR before any digits in
      //   this component), advance tokIdx so the next token receives the
      //   subsequent input.
      typedIdx++;
      if (justAutoAdvanced) {
        justAutoAdvanced = false;
      } else {
        tokIdx++;
      }
    }
  }

  // No digits consumed at all → garbage input.
  if (buffers.year == null && buffers.month == null && buffers.day == null) {
    return null;
  }

  return buffers;
}

/**
 * Resolves a COMPLETE typed display-format string to a LOCAL `Date`, or
 * `null` when the input is not a fully-formed, unambiguous, in-range date.
 *
 * Lets a date input commit a typed date (e.g. `'3/15/2026'`) as `YYYY-MM-DD`.
 *
 * Contract:
 * - Returns `new Date(year, month - 1, day)` (LOCAL midnight) ONLY when `raw`
 *   fully and unambiguously fills year + month + day for `displayFormat`
 *   (e.g. `'3/15/2026'` against `'M/d/yyyy'` → `Date(2026, 2, 15)`;
 *   `'15.03.2026'` against `'dd.MM.yyyy'` → the same local day).
 * - Returns `null` for incomplete/partial inputs (`'2026'`, `'3/'`, `'3/15'`),
 *   garbage (`'abc'`), and out-of-range values (`'2026-13-99'`,
 *   `'13/45/2026'`).
 * - A complete dash-ISO `'YYYY-MM-DD'` raw is also accepted (the dash-ISO typed
 *   case is itself a complete unambiguous date) and resolves to
 *   the same LOCAL midnight `Date` — NOT `new Date('YYYY-MM-DD')` (the UTC
 *   fallback that caused the drift).
 *
 * The `Date` is always built from LOCAL components — never via
 * `new Date(string)` — so it is the same local day in every host zone.
 *
 * Scoped to calendar-date resolution (year + month + day). `datetime` / `time`
 * typed input is not handled here; those kinds keep committing the verbatim raw
 * string (the problem applies to the `'date'` kind only).
 */
export function typedDisplayStringToLocalDate(raw: string, displayFormat: string): Date | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;

  // Complete dash-ISO bypass: a fully-formed `YYYY-MM-DD` is unambiguous in
  // every locale.
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    // Locale-aware path: ALL THREE components must be present.
    const tokens = tokenizeFormat(displayFormat);
    const parsed = walkTyped(trimmed, tokens);
    if (parsed == null) return null;
    // Completeness gate: a complete date needs the year fully filled (4 digits)
    // AND a month AND a day present. The 4-digit year is the unambiguous
    // anchor — a partial year prefix (`'202'`, `'2026'` with no month/day) or a
    // missing month/day means the user has not finished a full date, so we
    // defer to the verbatim-raw path. A single-digit
    // month/day (e.g. `'3'`/`'5'` from a `'M'`/`'d'` format) IS a complete
    // value: with the year fully typed and all three slots filled, the date
    // is fully determined. Range is validated below.
    if (
      parsed.year == null ||
      parsed.year.length !== 4 ||
      parsed.month == null ||
      parsed.day == null
    ) {
      return null;
    }
    year = Number(parsed.year);
    month = Number(parsed.month);
    day = Number(parsed.day);
  }

  // Range validation.
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  // Build a LOCAL-midnight Date. Reject values the calendar rolls over (e.g.
  // Feb 30 → Mar 2): a genuine complete date must round-trip its components.
  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}
