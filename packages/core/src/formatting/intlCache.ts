/**
 * Cached `Intl.DateTimeFormat` instances. Constructing one costs ~0.5-1 ms in Chrome and the date
 * operators need one per evaluated row. Instances are immutable, so they are cached forever keyed by
 * locale + options; the key space is the number of distinct field formats, which is small.
 */
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();

export function getCachedDateTimeFormat(
  locale: string | undefined,
  opts: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = (locale ?? '') + ' ' + JSON.stringify(opts);
  let fmt = dateTimeFormatCache.get(key);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat(locale, opts);
    } catch {
      fmt = new Intl.DateTimeFormat(undefined, opts);
    }
    dateTimeFormatCache.set(key, fmt);
  }
  return fmt;
}
