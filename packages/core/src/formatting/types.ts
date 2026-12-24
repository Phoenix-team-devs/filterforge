export type FormatType =
  'number' | 'currency' | 'percent' | 'date' | 'datetime' | 'time' | 'boolean';

export type DateStyle = 'short' | 'medium' | 'long' | 'full';
export type TimeStyle = 'short' | 'medium' | 'long';

/** Intl hour cycle for date/time formatting (`Intl.DateTimeFormat` `hourCycle`). */
export type HourCycle = 'h11' | 'h12' | 'h23' | 'h24';

/**
 * How a field shows its values. Date operators read it to match typed input such as `09/2026`
 * against the format the user sees.
 */
export interface FieldFormat {
  type?: FormatType;
  /** BCP 47 locale (e.g. 'en-US', 'fa-IR'). */
  locale?: string;
  /** For date and datetime. */
  dateStyle?: DateStyle;
  /** For datetime and time. */
  timeStyle?: TimeStyle;
  /** `true` → 12-hour, `false` → 24-hour. When not set, the locale decides. */
  hour12?: boolean;
  /** Takes precedence over `hour12`. */
  hourCycle?: HourCycle;
  /** A custom display function. When set, typed dates are matched as ISO dates only. */
  // `any`, not `unknown`: a function with narrower parameters must be assignable here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  display?: (value: any, context: any) => string;
}
