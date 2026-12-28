/**
 * Unit tests for reading typed dates and times.
 */
import { describe, it, expect } from 'vitest';
import {
  parseDateText,
  parseTypedDateTime,
  typedDisplayStringToLocalDate,
} from '../typedDateParser';

/* ------------------------------------------------------------------ */
/* typedDisplayStringToLocalDate — complete-typed-date                 */
/* resolution. A COMPLETE, in-range, unambiguous typed display-format  */
/* string resolves to a LOCAL-midnight Date (the same local day in    */
/* every host zone); everything else        */
/* (partial / garbage / out-of-range / calendar-rollover) returns      */
/* null, so a date input keeps the typed text as it is.                */
/*                                                                    */
/* The display formats below are the canonical token strings           */
/* `resolveDisplayDateFormat` emits per locale (separators are quoted  */
/* literals, e.g. `MM'/'dd'/'yyyy`) — the exact strings a date input    */
/* passes as `resolved.displayFormat`.                                 */
/* ------------------------------------------------------------------ */

describe('typedDisplayStringToLocalDate — complete typed date → LOCAL Date', () => {
  // Helper: assert a Date is exactly the given LOCAL y/m/d (m is 1-based).
  function expectLocalDay(d: Date | null, year: number, month1: number, day: number): void {
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(year);
    expect(d!.getMonth()).toBe(month1 - 1);
    expect(d!.getDate()).toBe(day);
    // LOCAL midnight — no time-of-day component leaks in.
    expect(d!.getHours()).toBe(0);
    expect(d!.getMinutes()).toBe(0);
    expect(d!.getSeconds()).toBe(0);
    expect(d!.getMilliseconds()).toBe(0);
  }

  it("en-US '3/15/2026' (M/d/yyyy form) → LOCAL 2026-03-15", () => {
    // A date input passes the resolved en-US display format (quoted-separator
    // token string). A complete typed slash date resolves to local March 15.
    expectLocalDay(typedDisplayStringToLocalDate('3/15/2026', "MM'/'dd'/'yyyy"), 2026, 3, 15);
  });

  it("de-DE '15.03.2026' (dd.MM.yyyy form) → LOCAL 2026-03-15 (same local day as the en-US case)", () => {
    expectLocalDay(typedDisplayStringToLocalDate('15.03.2026', "dd'.'MM'.'yyyy"), 2026, 3, 15);
  });

  it("complete dash-ISO '2026-03-15' resolves to LOCAL 2026-03-15 against ANY display format (not new Date(string) UTC)", () => {
    // The dash-ISO bypass accepts a complete YYYY-MM-DD regardless of the
    // column's locale format and builds a LOCAL Date — NOT new Date('...')
    // (which would be UTC midnight and drift under a UTC-negative zone).
    expectLocalDay(typedDisplayStringToLocalDate('2026-03-15', "MM'/'dd'/'yyyy"), 2026, 3, 15);
    expectLocalDay(typedDisplayStringToLocalDate('2026-03-15', "dd'.'MM'.'yyyy"), 2026, 3, 15);
    expectLocalDay(typedDisplayStringToLocalDate('2026-03-15', "yyyy'/'MM'/'dd"), 2026, 3, 15);
  });

  it('returns null for partial / incomplete inputs (defers to verbatim-raw narrowing)', () => {
    // Year-only, month-only-with-separator, month+day-no-year — none are a
    // complete date; a date input keeps committing the verbatim raw string.
    expect(typedDisplayStringToLocalDate('2026', "MM'/'dd'/'yyyy")).toBeNull();
    expect(typedDisplayStringToLocalDate('3/', "MM'/'dd'/'yyyy")).toBeNull();
    expect(typedDisplayStringToLocalDate('3/15', "MM'/'dd'/'yyyy")).toBeNull();
  });

  it("returns null for garbage input ('abc')", () => {
    expect(typedDisplayStringToLocalDate('abc', "MM'/'dd'/'yyyy")).toBeNull();
  });

  it("returns null for out-of-range components ('2026-13-99')", () => {
    expect(typedDisplayStringToLocalDate('2026-13-99', "MM'/'dd'/'yyyy")).toBeNull();
  });

  it('returns null for a calendar rollover (Feb 30 → would roll to March)', () => {
    // A genuine complete date must round-trip its components. Feb 30 rolls
    // over in the Date constructor (→ Mar 2), so the helper rejects it.
    expect(typedDisplayStringToLocalDate('2/30/2026', "MM'/'dd'/'yyyy")).toBeNull();
    // de-DE shape of the same impossible day.
    expect(typedDisplayStringToLocalDate('30.02.2026', "dd'.'MM'.'yyyy")).toBeNull();
  });

  it('returns null for an empty / whitespace-only string', () => {
    expect(typedDisplayStringToLocalDate('', "MM'/'dd'/'yyyy")).toBeNull();
    expect(typedDisplayStringToLocalDate('   ', "MM'/'dd'/'yyyy")).toBeNull();
  });
});

type Format = Parameters<typeof parseTypedDateTime>[1];
/** The typed text as `YYYY-MM-DD HH:mm:ss`, with only the parts that were read. */
function read(typed: string, format: Partial<Format>): string | undefined {
  const value = parseTypedDateTime(typed, { formatType: 'date', ...format });
  if (!value) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  const { day, time } = value;
  return [
    day && `${day.year}-${pad(day.month)}-${pad(day.day)}`,
    time &&
      [time.hour, time.minute, time.second]
        .filter((n) => n !== undefined)
        .map((n) => pad(n!))
        .join(':'),
  ]
    .filter(Boolean)
    .join(' ');
}

describe('parseTypedDateTime', () => {
  it.each([
    // Order
    ['en-US', 'short', '3/5/2026', '2026-03-05'],
    ['en-GB', 'short', '3/5/2026', '2026-05-03'],
    ['de-DE', 'short', '5.3.2026', '2026-03-05'],
    ['ja-JP', 'short', '2026/03/05', '2026-03-05'],
    // Padding, separators
    ['en-US', 'short', '03/05/2026', '2026-03-05'],
    ['en-US', 'short', '03052026', '2026-03-05'],
    ['en-US', 'short', ' 3-5-2026 ', '2026-03-05'],
    // Two-digit years are 1950 to 2049, as the field shows them
    ['en-US', 'short', '3/5/26', '2026-03-05'],
    ['en-US', 'short', '3/5/50', '1950-03-05'],
    ['en-US', 'short', '3/5/49', '2049-03-05'],
    // Month names, in the field's style or another one of its language
    ['en-US', 'medium', 'Mar 5, 2026', '2026-03-05'],
    ['en-US', 'medium', 'mar 5 2026', '2026-03-05'],
    ['en-US', 'medium', 'March 5, 2026', '2026-03-05'],
    ['en-US', 'medium', '3/5/2026', '2026-03-05'],
    ['en-US', 'full', 'Thursday, March 5, 2026', '2026-03-05'],
    ['de-DE', 'long', '5. März 2026', '2026-03-05'],
    ['es-ES', 'long', '5 de marzo de 2026', '2026-03-05'],
    ['he-IL', 'medium', '5 במרץ 2026', '2026-03-05'],
    ['ja-JP', 'long', '2026年3月5日', '2026-03-05'],
    // The field's digits and calendar
    ['fa-IR', 'short', '۱۴۰۴/۱۲/۱۴', '2026-03-05'],
    ['fa-IR', 'short', '1404/12/14', '2026-03-05'],
    ['fa-IR', 'medium', '۱۴ اسفند ۱۴۰۴', '2026-03-05'],
    ['fa-IR-u-ca-gregory', 'short', '۲۰۲۶/۳/۵', '2026-03-05'],
    ['ar-EG', 'short', '٥/٣/٢٠٢٦', '2026-03-05'],
    ['th-TH', 'medium', '5 มี.ค. 2569', '2026-03-05'],
    // A leap day of either calendar
    ['en-US', 'short', '2/29/2028', '2028-02-29'],
    ['fa-IR', 'short', '۱۴۰۳/۱۲/۳۰', '2025-03-20'],
  ] as const)('%s %s: %s', (locale, dateStyle, typed, expected) => {
    expect(read(typed, { locale, dateStyle })).toBe(expected);
  });

  it.each([
    ['en-US', '2/30/2026'],
    ['en-US', '2/29/2026'],
    ['en-US', '4/31/2026'],
    ['en-US', 'Feb 30, 2026'],
    ['en-US', '15/3/2026'],
    ['de-DE', '3.15.2026'],
    ['fa-IR', '۱۴۰۴/۱۲/۳۰'],
    ['fa-IR', '۱۴۰۴/۷/۳۱'],
    ['en-US', '3/5'],
    ['en-US', '2026'],
    ['en-US', '3/5/202'],
    ['en-US', '3/5/2026 2:05 PM'],
    ['en-US', 'Friday, March 5, 2026'],
    ['en-US', 'foo 3/5/2026'],
    ['en-US', 'abc'],
    ['en-US', ''],
  ])('%s refuses %j', (locale, typed) => {
    expect(read(typed, { locale })).toBeUndefined();
  });

  it.each([
    ['en-US', {}, '2:05 PM', '14:05'],
    ['en-US', {}, '12:05 AM', '00:05'],
    ['en-US', {}, '12:05 pm', '12:05'],
    ['en-US', {}, '14:05', '14:05'],
    ['en-US', { timeStyle: 'medium' }, '2:05:07 PM', '14:05:07'],
    ['en-US', { hourCycle: 'h11' }, '0:05 PM', '12:05'],
    ['en-US', { hourCycle: 'h24' }, '24:05', '00:05'],
    ['de-DE', {}, '2:05 PM', '14:05'],
    ['fi-FI', {}, '14.05', '14:05'],
    ['fa-IR', {}, '۱۴:۰۵', '14:05'],
    ['ar-EG', {}, '٢:٠٥ م', '14:05'],
    ['ko-KR', { timeStyle: 'long', hourCycle: 'h23' }, '9시 5분 7초', '09:05:07'],
  ] as const)('time in %s %j: %s', (locale, format, typed, expected) => {
    expect(read(typed, { formatType: 'time', locale, ...format })).toBe(expected);
  });

  it.each(['24:05', '9:5', '9:60', '13:05 AM', '9', '3/5/2026', 'noon'])(
    'refuses the time %j',
    (typed) => {
      expect(read(typed, { formatType: 'time', locale: 'en-US' })).toBeUndefined();
    }
  );

  it.each([
    ['en-US', '3/5/2026, 2:05 PM', '2026-03-05 14:05'],
    ['en-US', '3/5/2026 14:05:07', '2026-03-05 14:05:07'],
    ['en-US', '3/5/2026', '2026-03-05'],
    ['en-US', '3/5/2026 2', undefined],
    ['da-DK', '05.03.26 14.05', '2026-03-05 14:05'],
    ['vi-VN', '14:05 5/3/26', '2026-03-05 14:05'],
    ['fa-IR', '۱۴۰۴/۱۲/۱۴, ۱۴:۰۵', '2026-03-05 14:05'],
  ])('date and time in %s: %s', (locale, typed, expected) => {
    expect(read(typed, { formatType: 'datetime', locale })).toBe(expected);
  });

  it('reads back what the field shows, in many languages', () => {
    const at = [new Date(2026, 2, 5, 14, 5, 7), new Date(2026, 11, 31, 0, 9, 40)];
    const locales =
      'en-US en-GB fa-IR ar-EG th he ja zh-TW vi ko hu lt lv bg ru fi da es ca eu bn mn fr-CA tr de';
    for (const locale of locales.split(' ')) {
      for (const dateStyle of ['short', 'medium', 'long', 'full'] as const) {
        for (const timeStyle of ['short', 'medium', 'long'] as const) {
          for (const date of at) {
            const shown = new Intl.DateTimeFormat(locale, { dateStyle, timeStyle }).format(date);
            const value = parseTypedDateTime(shown, {
              formatType: 'datetime',
              locale,
              dateStyle,
              timeStyle,
            });
            expect(value, `${locale} ${shown}`).toEqual({
              day: { year: 2026, month: date.getMonth() + 1, day: date.getDate() },
              time: {
                hour: date.getHours(),
                minute: date.getMinutes(),
                second: timeStyle === 'short' ? undefined : date.getSeconds(),
              },
            });
          }
        }
      }
    }
  }, 20_000);
});

describe('parseDateText', () => {
  it('is NaN for a day that does not exist, with or without a time', () => {
    for (const text of [
      '2026-02-30',
      '2026-02-29',
      '2026-02-30T10:00',
      '2026-02-30 10:00Z',
      '2026-13-01',
    ]) {
      expect(parseDateText(text), text).toBeNaN();
    }
    expect(parseDateText('2028-02-29')).toBe(Date.UTC(2028, 1, 29));
    expect(parseDateText('0001-01-01')).toBe(Date.parse('0001-01-01'));
  });
});
