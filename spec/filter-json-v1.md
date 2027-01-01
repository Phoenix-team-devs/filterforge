# FilterForge JSON filter format, version 1

A filter is plain JSON. You can save it, put it in a URL, or send it to a server. This page describes
version 1 of the format, and [`filter-json-v1.schema.json`](filter-json-v1.schema.json) is the same thing
as a JSON Schema (draft 2020-12).

```json
{
  "type": "and",
  "children": [
    { "type": "filter", "field": "active", "operator": "equals", "value": true },
    {
      "type": "or",
      "not": true,
      "children": [
        { "type": "filter", "field": "city", "operator": "equals", "value": "Izmir" },
        { "type": "filter", "field": "joined", "operator": "before", "value": "2026-01-01" }
      ]
    }
  ]
}
```

This keeps the rows that are active, except those in Izmir and those that joined before 2026.

## The document

A document is one of these:

- a **tree**: a group or a single condition, as above
- an **envelope** that names the version: `{ "version": 1, "filter": <tree> }`

Both mean the same. A document without a version is version 1. Property names not listed on this page are
errors, so a typing mistake never changes a filter silently.

## Groups

| Property | Required | Meaning |
| --- | --- | --- |
| `type` | yes | `"and"`: every child must match. `"or"`: at least one child must match. |
| `children` | yes | An array of groups and conditions, in any mix. |
| `not` | no | `true` turns the group around: it matches the rows it would otherwise leave out. Default `false`. |

`{ "type": "and", "children": [] }` is the empty filter. Any group with nothing to test matches every row when
it is the whole filter, and is skipped inside another group. This holds for `and` and `or`, with or without
`not`.

Groups can be nested up to 100 deep. A reader may refuse a document that goes deeper.

## Conditions

| Property | Required | Meaning |
| --- | --- | --- |
| `type` | yes | `"filter"` |
| `field` | yes | The name of the field to test. Not empty. |
| `operator` | yes | One of the operators below, or the name of a custom operator. |
| `value` | yes | What to compare with. Its form depends on the operator. |
| `caseSensitive` | no | `true` makes a text comparison case-sensitive. Default `false`. Ignored by operators that do not compare text. |

### Operators

| Operator | Value |
| --- | --- |
| `contains`, `not-contains`, `starts-with`, `ends-with` | string, not empty |
| `equals`, `not-equals` | string (not empty), number, `true` or `false`; a date is a string, and must exist on a date field |
| `gt`, `gte`, `lt`, `lte` | number |
| `before`, `after` | date, date and time, or time of day |
| `between` | array of two numbers, two dates, two dates with a time, or two times; not a mix |
| `is-empty`, `is-not-empty` | ignored; write `null` |

`between` includes both ends, and the order of the two values does not matter: `["22:00", "06:00"]` is the time from
06:00 to 22:00, not the night.

Date and time fields use `equals`, `not-equals`, `before`, `after`, `between`, `is-empty` and `is-not-empty`. The
format does not know the type of a field, so a text operator or a number check (`gt`, `gte`, `lt`, `lte`, a `between` of numbers) there is still a valid document.
`filterRows` and `createPredicate` of `@filterforge/core` skip such a condition.

To find empty values use `is-empty`, not `equals` with an empty string.

On number, date and yes/no fields, an `equals` or `not-equals` value of only whitespace is not a value. A reader that
knows the fields should report it and, when filtering, skip the condition as if it were not there.

On number, date and yes/no fields, `NaN` and text with only whitespace are empty values: `is-empty` matches
them. On text and select fields, text with only whitespace is not empty. In `@filterforge/core`, `filterRows` and
`createPredicate` go by the declared type of the field; with `evaluateFilterExpression`, set the `fieldType` of
the field in `columnContext`.

`NaN` and an invalid date are not values: text searches do not find them as text.

A row without a value never matches `equals`, `contains`, `gt` and the like, so it does match `not-equals`,
`not-contains` and a group with `not: true`. SQL leaves such rows out unless the query says otherwise.

Text is compared without regard to case by the general Unicode rules, not by the rules of one language.

Any other name is a **custom operator**. Its value is a string, a number, `true`, `false`, `null`, or an
array of two strings, numbers or `null`s. A document with a custom operator is valid even when the reader
does not know the operator. `filterRows` and `createPredicate` in `@filterforge/core` skip such a condition; a
server should refuse the document instead, because skipping a condition changes which rows match: it can return
more rows or fewer.

#### Converting and strict matching

`equals` and `not-equals` have two modes. The mode is chosen by the program that filters, not by the document. In
`@filterforge/core`, pass `strictMatching` to `filterRows`, `createPredicate` or `evaluateFilterExpression`. The
default is `false`.

| Value | Converting (default) also matches | Strict matches only |
| --- | --- | --- |
| number | text that reads as the number (`"007"`, `" 7 "`, `"0x7"`, `"7e0"` for `7`); `true` for `1`, `false` for `0`; a date for its milliseconds | a number |
| `true`, `false` | a number (`0` is `false`, any other is `true`); the text `true`, `1`, `yes`, `false`, `0`, `no` in any case | `true` or `false` |
| date, date and time, time of day (on a date field) | a date, a timestamp number or ISO text of that day, minute or second | a date value of the language (`Date` in JavaScript) of that day, minute or second; text written the same way as a text value |
| other text | another kind of value written the same way (`7` for `"7"`) | text |

A filter document writes a date as text, so in strict mode that text still stands for a date when the row holds a
`Date`. A row that holds text is compared as written: `"09:15:00"` does not equal `"09:15"`. Other operators are
not affected.

### Values

- **Numbers** are JSON numbers: `10`, not `"10"`.
- **Dates** are ISO-8601 strings. Write a date without a time as `YYYY-MM-DD`. In a filter and in a row
  alike it means that calendar day wherever it is read, from local midnight, so a saved filter does not move to another day in another time zone.
- **A date and time** is `YYYY-MM-DDTHH:mm`, with optional seconds, and an optional `Z` or offset such as
  `+03:30`, up to 14 hours. Without an offset it is local time.
- On a text or select field, `before`, `after` and a `between` of dates do not fit: text is not a date. Neither do
  a text operator, `gt`, `gte`, `lt`, `lte` and a `between` of numbers on a date field. A reader that knows the fields should report such a condition and, when
  filtering, skip it as if it were not there.
- **A time of day** is `HH:mm` or `HH:mm:ss`, in 24-hour form. Only a date field reads an `equals` or `not-equals` value as
  a date or time; on any other field such a value, and a date-shaped one, is text. In `@filterforge/core`,
  `filterRows` and `createPredicate` do this from the declared field types; with `evaluateFilterExpression`, set the
  `fieldType` of the field in `columnContext`. With no `fieldType` there, `equals` and `not-equals` read a date or time value as a date or time.
- A date or time stands for all of what is written: `2026-01-15` is the whole day, `09:15` is 09:15:00 to
  09:15:59, and `09:15:30` is that whole second. So `equals` with `09:15` matches 09:15:30, `after` with `09:15`
  starts at 09:16, and `between` with `17:00` as its later end includes 17:00:30.
- A date that does not exist, such as `2026-02-30`, is an error in `before`, `after` and `between`. In `equals`
  and `not-equals` the value can be any text, because the format does not know which fields hold dates. A
  reader that knows the fields should refuse such a date on a date field.
- Dates in a display format, such as `31/12/2026`, are not part of the format. `before`, `after` and `between`
  refuse them. `equals` cannot tell them from other text, so there they are accepted and match nothing useful.

A condition must be complete. A condition the user has not given a value yet does not belong in a saved
filter.

## Old filters

Filters saved by GridForge name the field `columnId`. Readers accept `columnId` in place of `field` and
treat it the same. A condition cannot have both. Writers always write `field`.

GridForge also saves a number as the value of `starts-with` on number columns. Readers accept it and treat it
as text. Dates that GridForge saved exactly as they were typed, such as `1/15/2026` or `2026`, are not part
of the format. `before`, `after` and `between` refuse them. `equals` and `not-equals` accept them as plain
text and will not find the date, so convert them to `YYYY-MM-DD` first.

## Checking a filter

In JavaScript:

```js
import { validateFilter } from '@filterforge/core';

const result = validateFilter(JSON.parse(text));
if (result.ok) {
  use(result.value); // the tree, without the envelope and with `field` everywhere
} else {
  console.log(result.errors); // [{ path: '/children/0/value', message: '"gt" needs a number.' }]
}
```

`validateFilter` checks the format. It does not know which custom operators your app has, and it knows the
fields only when you pass them: `validateFilter(json, { fields })` also refuses a date that does not exist in
`equals` and `not-equals` on a date field, an operator that does not fit its field, and an `equals` or
`not-equals` value of only whitespace on a number, date or yes/no field. A server must still check that the
user may filter by a field, and must never build SQL from the text of a filter.

In other languages, use the JSON Schema. Its date and time patterns need a regular expression engine with
negative lookahead, `(?!...)`. JavaScript and .NET have it. The standard engines of Go and Rust do not, so there
use a schema library that lets you choose the engine.

## Fixtures

Every file in [`fixtures/valid`](fixtures/valid) is a valid document and every file in
[`fixtures/invalid`](fixtures/invalid) is not. An implementation in any language can use them as its tests.
