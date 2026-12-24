import { describe, it, expect } from 'vitest';
import { resolveDisplayDateFormat } from '../displayDateFormat';

// Helper: strip react-datepicker literal-quoting (the implementation wraps
// literal characters in single-quotes per the date-fns grammar — see
// `escapeLiteral` in `displayDateFormat.ts`). This lets us assert the
// semantic token shape without depending on the exact quoting characters,
// which is the contract documented for format synthesis.
function stripLiteralQuotes(s: string): string {
  return s.replace(/'/g, '');
}

describe('resolveDisplayDateFormat — date axis, per-locale display format', () => {
  it("date / en-US / short → M, d, yyyy tokens with '/' separators", () => {
    // The resolver now always emits a
    // 4-digit year token (`yyyy`) regardless of what `Intl.formatToParts`
    // claims for the anchor date — `Intl.DateTimeFormat(...).format(date)`
    // in real browsers emits the 4-digit year for `dateStyle: 'short'`,
    // while node/jsdom's `formatToParts` may emit a 2-digit-year part.
    // The picker now matches the live `format()` output by construction.
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      defaultLocale: 'en-US',
      dateStyle: 'short',
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^M{1,2}\/d{1,2}\/yyyy$/);
  });

  it("date / en-GB / short → d, M, yyyy tokens with '/' separators", () => {
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      defaultLocale: 'en-GB',
      dateStyle: 'short',
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^d{1,2}\/M{1,2}\/yyyy$/);
  });

  it("date / de-DE / short → d, M, yyyy tokens with '.' separators", () => {
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      defaultLocale: 'de-DE',
      dateStyle: 'short',
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^d{1,2}\.M{1,2}\.yyyy$/);
  });

  it("date / ja-JP / short → yyyy, M, d tokens with '/' separators", () => {
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      defaultLocale: 'ja-JP',
      dateStyle: 'short',
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^yyyy\/M{1,2}\/d{1,2}$/);
  });
});

describe('resolveDisplayDateFormat — datetime + time format synthesis', () => {
  it('datetime / en-US / short + short / hour12 → date tokens + h:mm aa', () => {
    const out = resolveDisplayDateFormat({
      formatType: 'datetime',
      defaultLocale: 'en-US',
      dateStyle: 'short',
      timeStyle: 'short',
      hour12: true,
    });
    const stripped = stripLiteralQuotes(out);
    // Date tokens (M/d/yy or M/d/yyyy) followed by time tokens with 12-hour
    // (h or hh) and dayPeriod (aa). Locale literals are stripped for the
    // assertion.
    expect(stripped).toMatch(/^M{1,2}\/d{1,2}\/yyyy[, ]+h{1,2}:mm.*aa$/);
  });

  it('datetime / en-GB / short + short / hour23 → date tokens + HH:mm', () => {
    const out = resolveDisplayDateFormat({
      formatType: 'datetime',
      defaultLocale: 'en-GB',
      dateStyle: 'short',
      timeStyle: 'short',
      hour12: false,
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^d{1,2}\/M{1,2}\/yyyy[, ]+H{1,2}:mm$/);
  });

  it("time / en-US / hour12 → 'h:mm aa' (after literal-quote stripping)", () => {
    const out = resolveDisplayDateFormat({
      formatType: 'time',
      defaultLocale: 'en-US',
      timeStyle: 'short',
      hour12: true,
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^h{1,2}:mm.*aa$/);
  });

  it("time / de-DE / hour23 → 'HH:mm' (after literal-quote stripping)", () => {
    const out = resolveDisplayDateFormat({
      formatType: 'time',
      defaultLocale: 'de-DE',
      timeStyle: 'short',
      hour12: false,
    });
    const stripped = stripLiteralQuotes(out);
    expect(stripped).toMatch(/^H{1,2}:mm$/);
  });
});

describe('resolveDisplayDateFormat — locale fallback chain', () => {
  it('field locale overrides defaultLocale', () => {
    // The field wants de-DE; the default is en-US. The output must
    // reflect German short-date shape (d.M.y), NOT en-US (M/d/y).
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      locale: 'de-DE',
      defaultLocale: 'en-US',
      dateStyle: 'short',
    });
    const stripped = stripLiteralQuotes(out);
    // Crucial: '.' separator (de-DE convention), NOT '/' (en-US).
    expect(stripped).toContain('.');
    expect(stripped).not.toContain('/');
  });

  it('null defaultLocale + undefined field locale → platform default does not throw', () => {
    expect(() =>
      resolveDisplayDateFormat({
        formatType: 'date',
        defaultLocale: undefined,
        dateStyle: 'short',
      })
    ).not.toThrow();
    const out = resolveDisplayDateFormat({
      formatType: 'date',
      defaultLocale: undefined,
      dateStyle: 'short',
    });
    // Platform default yields a non-empty token string with year+month+day.
    expect(out).toMatch(/y/);
    expect(out.toLowerCase()).toMatch(/m/);
    expect(out).toMatch(/d/);
  });
});
