# Changelog

## [Unreleased]

### Added

- A filter engine that works without React: nest `and` / `or` groups, keep the other rows with `not: true`, and save or load the filter as JSON. It has 15 built-in operators, and `defineOperator` adds your own.
- `filterRows` and `createPredicate` filter plain JavaScript objects, where a field a row does not have counts as no value (also `constructor` or `toString`). `evaluateFilterExpression` tests one row with your own value lookup. Unfinished conditions are ignored, and `isFilterActive` and `isFilterExpressionEqual` check and compare filters.
- Dates and times match at the precision written: `2026-01-15` is that whole day in the user's time zone (also with `evaluateFilterExpression`), `09:15` the whole minute, and `between` includes both ends, so filters moved from GridForge can show different rows. A check that does not fit its field (a text operator or a number check such as `gt` on a date field, `before`, `after` or a date `between` on a text field) is ignored by `filterRows` and reported by `validateFilter` with fields, and `evaluateFilterExpression` also reads dates as the field's format shows them.
- Only date fields read an `equals` or `not-equals` value as a date or time; other fields compare `09:15` or `2026-01-15` as text. With `evaluateFilterExpression`, set `isDate: false` or `isText: true` for the field in `columnContext`.
- `strictMatching: true` stops `equals` and `not-equals` from converting between types: the text `007` no longer equals the number `7`. The default, `false`, converts.
- A `NaN` or invalid date cell has no value for text operators: `contains "a"` does not find it.
- On yes/no fields, `NaN` and text with only spaces count as empty. With `evaluateFilterExpression`, set `isBoolean: true` for the field in `columnContext`.
- `validateFilter` lists the problems in a saved filter and accepts the old `columnId`; give it your fields and it also reports a date that does not exist, such as `2026-02-30`. The JSON format, version 1, is in the repository's `spec/` folder with a JSON Schema and examples.
