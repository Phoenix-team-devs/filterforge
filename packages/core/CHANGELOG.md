# Changelog

## [Unreleased]

### Added

- A filter engine that works without React: nest `and` / `or` groups, keep the other rows with `not: true`, and save or load the filter as JSON. It has 15 built-in operators, and `defineOperator` adds your own.
- `filterRows` and `createPredicate` filter plain JavaScript objects, where a field a row does not have counts as no value (also `constructor` or `toString`). `evaluateFilterExpression` tests one row with your own value lookup. Unfinished conditions are ignored. `isFilterActive(tree, { fields })` tells whether `filterRows` with the same fields applies any condition, and `isFilterExpressionEqual` compares filters.
- Dates and times match at the precision written, in the user's time zone: `2026-01-15` is the whole day, `09:15` the whole minute, and `between` includes both ends. Filters moved from GridForge can show different rows.
- Each field type has its own rules: only date fields read `equals` values as dates or times, `NaN` and blank text are empty on number, date and yes/no fields, and `filterRows` ignores a check that does not fit, such as `gt` on a date field, or an `equals` or `not-equals` value of only spaces on a number, date or yes/no field. With `evaluateFilterExpression`, give the `fieldType` of the field in `columnContext`.
- A `NaN` or invalid date cell has no value for text operators: `contains "a"` does not find it.
- `strictMatching: true` stops `equals` and `not-equals` from converting between types: the text `007` no longer equals the number `7`. The default, `false`, converts.
- `validateFilter` lists the problems in a saved filter and accepts the old `columnId`; give it your fields and it also reports a date that does not exist, such as `2026-02-30`. The JSON format, version 1, is in the repository's `spec/` folder with a JSON Schema and examples.
