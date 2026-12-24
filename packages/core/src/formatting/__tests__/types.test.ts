import { it, expectTypeOf } from 'vitest';
import type { FieldFormat } from '../types';

// The column format type of GridForge. It must stay assignable to `FieldFormat`, and the other way
// round, so operators written against either type work in both.
interface FormatContext {
  rowIndex?: number;
  columnId?: string;
  row?: unknown;
  column?: unknown;
  locale?: string;
}
interface ColumnFormat {
  type?: 'number' | 'currency' | 'percent' | 'date' | 'datetime' | 'time' | 'boolean';
  locale?: string;
  currency?: string;
  precision?: number;
  dateStyle?: 'short' | 'medium' | 'long' | 'full';
  timeStyle?: 'short' | 'medium' | 'long';
  hour12?: boolean;
  hourCycle?: 'h11' | 'h12' | 'h23' | 'h24';
  display?: (value: unknown, ctx: FormatContext) => string;
  parse?: (input: string, ctx: FormatContext) => unknown;
}

it('a GridForge column format is a FieldFormat', () => {
  expectTypeOf<ColumnFormat>().toMatchTypeOf<FieldFormat>();
  expectTypeOf<FieldFormat>().toMatchTypeOf<ColumnFormat>();
});
