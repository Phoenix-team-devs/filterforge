# Changelog

## [Unreleased]

### Added

- A filter engine that works without React: describe a filter as a tree of conditions joined by `and` / `or` groups, and save or load it as JSON.
- `filterRows` and `createPredicate` filter plain JavaScript objects. Unfinished conditions are ignored, and a date like `2026-01-15` on a date field matches that day in the user's time zone.
- Add `not: true` to a group to keep the rows it would otherwise leave out.
- The JSON filter format, version 1, is written down in the `spec/` folder of the repository, with a JSON Schema and example filters you can use as tests in any language.
- On a text or select field, a value such as `90:00`, `09:15` or `2026-01-15` is compared as text by `equals` and `not-equals`, not as a time of day or a date, so filters moved from GridForge can show different rows. With `evaluateFilterExpression`, set `isText: true` for the field in `columnContext`.
- `validateFilter` checks a saved filter and returns the filter tree, or the problems found, each with its place. It also accepts filters that use the old `columnId`.
- 15 built-in operators for text, numbers, dates and empty values, and `defineOperator` to add your own.
- Helpers to check whether a filter does anything (`isFilterActive`), compare two filters (`isFilterExpressionEqual`) and test a single row with your own value lookup (`evaluateFilterExpression`).
