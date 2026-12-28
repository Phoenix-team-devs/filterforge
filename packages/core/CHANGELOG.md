# Changelog

## [Unreleased]

### Added

- A filter engine that works without React: nest `and` / `or` groups, keep the other rows with `not: true`, and save or load the filter as JSON. It has 15 built-in operators, and `defineOperator` adds your own.
- `filterRows` and `createPredicate` filter plain JavaScript objects. Unfinished conditions are ignored, and a date like `2026-01-15` on a date field matches that day in the user's time zone.
- On text and select fields, `equals` and `not-equals` compare values such as `90:00`, `09:15` or `2026-01-15` as text, so filters moved from GridForge can show different rows. With `evaluateFilterExpression`, set `isText: true` for the field in `columnContext`.
- `validateFilter` checks a saved filter and lists any problems, and it accepts the old `columnId`. The JSON format, version 1, is in the repository's `spec/` folder with a JSON Schema and examples.
- Helpers to check whether a filter does anything (`isFilterActive`), compare two filters (`isFilterExpressionEqual`) and test a single row with your own value lookup (`evaluateFilterExpression`).
