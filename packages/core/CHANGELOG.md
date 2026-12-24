# Changelog

## [Unreleased]

### Added

- A filter engine that works without React: describe a filter as a tree of conditions joined by `and` / `or` groups, and save or load it as JSON.
- `filterRows` and `createPredicate` filter plain JavaScript objects. Unfinished conditions are ignored, and a date like `2026-01-15` on a date field matches that day in the user's time zone.
- Add `not: true` to a group to keep the rows it would otherwise leave out.
- 15 built-in operators for text, numbers, dates and empty values, and `defineOperator` to add your own.
- Helpers to check whether a filter does anything (`isFilterActive`), compare two filters (`isFilterExpressionEqual`) and test a single row with your own value lookup (`evaluateFilterExpression`).
