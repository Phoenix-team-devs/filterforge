/**
 * Derives a date format token string from `Intl.DateTimeFormat`, so typed dates can be matched
 * against the format the user sees.
 */
import { getCachedDateTimeFormat } from './intlCache';
import type { DateStyle, TimeStyle, HourCycle } from './types';

export type DateAxisKind = 'date' | 'datetime' | 'time';

export interface ResolveDisplayDateFormatInput {
  formatType: DateAxisKind;
  /** The field's own locale. */
  locale?: string;
  /** Used when `locale` is not set. */
  defaultLocale?: string;
  dateStyle?: DateStyle;
  timeStyle?: TimeStyle;
  hour12?: boolean;
  hourCycle?: HourCycle;
}

function canonicalizeLocaleTag(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const canonical = Intl.getCanonicalLocales(raw);
    return canonical && canonical.length > 0 ? canonical[0] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Anchor date chosen so every Intl part is unambiguously identifiable
 * (month 12, day 25, year 2001, hour 13, minute 14).
 */
const ANCHOR_DATE = new Date(2001, 11, 25, 13, 14, 0);

function escapeLiteral(value: string): string {
  // react-datepicker uses `'` to escape literal sequences (date-fns format
  // grammar). Internal single-quotes are doubled to `''`.
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Translates `Intl.DateTimeFormat.formatToParts` output to a `react-datepicker`
 * `dateFormat` token string.
 */
function partsToTokenString(
  parts: Intl.DateTimeFormatPart[],
  resolvedHourCycle: string | undefined
): string {
  // Determine if we are in a 12-hour context (h11 / h12) so that hour parts
  // map to `h` / `hh` rather than `H` / `HH`.
  const is12Hour = resolvedHourCycle === 'h11' || resolvedHourCycle === 'h12';

  let out = '';
  for (const part of parts) {
    const value = part.value;
    switch (part.type) {
      case 'year': {
        // Always four digits, also where the locale prints two: `26` alone is ambiguous.
        out += 'yyyy';
        break;
      }
      case 'month': {
        // `formatToParts` gives the formatted value (digits for numeric,
        // localized name for long/short). Numeric → `M` / `MM`; non-numeric
        // → `MMM` / `MMMM`.
        if (/^\d+$/.test(value)) {
          out += value.length >= 2 ? 'MM' : 'M';
        } else if (value.length <= 4) {
          out += 'MMM';
        } else {
          out += 'MMMM';
        }
        break;
      }
      case 'day': {
        out += value.length >= 2 ? 'dd' : 'd';
        break;
      }
      case 'weekday': {
        // Short names are typically 2-4 chars in Latin scripts; long are
        // longer. We approximate via length but conservatively prefer EEE
        // unless the value is clearly long-form.
        out += value.length >= 6 ? 'EEEE' : 'EEE';
        break;
      }
      case 'hour': {
        if (is12Hour) {
          out += value.length >= 2 ? 'hh' : 'h';
        } else {
          out += value.length >= 2 ? 'HH' : 'H';
        }
        break;
      }
      case 'minute': {
        out += 'mm';
        break;
      }
      case 'second': {
        out += 'ss';
        break;
      }
      case 'dayPeriod': {
        out += 'aa';
        break;
      }
      case 'literal':
      default: {
        out += escapeLiteral(value);
        break;
      }
    }
  }
  return out;
}

/**
 * Resolves the format token string (`MM/dd/yyyy`, `dd.MM.yyyy`, …) that `Intl.DateTimeFormat` uses
 * for the given options.
 */
export function resolveDisplayDateFormat(input: ResolveDisplayDateFormatInput): string {
  // 1. Effective locale (the field's own locale beats the default).
  const rawLocale = input.locale ?? input.defaultLocale ?? undefined;
  const locale = rawLocale ? canonicalizeLocaleTag(rawLocale) : undefined;

  // 2. Build Intl options per formatType.
  const hourOptionsBase: Intl.DateTimeFormatOptions = {};
  if (input.hourCycle != null) {
    hourOptionsBase.hourCycle = input.hourCycle;
  } else if (input.hour12 !== undefined) {
    hourOptionsBase.hourCycle = input.hour12 ? 'h12' : 'h23';
  }

  let intlOpts: Intl.DateTimeFormatOptions;
  switch (input.formatType) {
    case 'date': {
      intlOpts = { dateStyle: input.dateStyle ?? 'short' };
      break;
    }
    case 'datetime': {
      intlOpts = {
        dateStyle: input.dateStyle ?? 'short',
        timeStyle: input.timeStyle ?? 'short',
        ...hourOptionsBase,
      };
      break;
    }
    case 'time': {
      intlOpts = {
        timeStyle: input.timeStyle ?? 'short',
        ...hourOptionsBase,
      };
      break;
    }
  }

  // 3. Format the anchor + walk parts.
  const fmt = getCachedDateTimeFormat(locale, intlOpts);
  const resolvedOptions = fmt.resolvedOptions() as Intl.ResolvedDateTimeFormatOptions & {
    hourCycle?: string;
  };
  const parts = fmt.formatToParts(ANCHOR_DATE);
  return partsToTokenString(parts, resolvedOptions.hourCycle);
}
