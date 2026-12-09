
An INI format parser & serializer.

## Note

-   Sections are treated as nested objects.

-   Section-less items are treated as globals.

## Usage

Consider an INI file such as the following:

```ini
; This comment is being ignored
scope = global

[database]
user = dbuser
password = dbpassword
database = use_this_database

[paths.default]
datadir = /var/lib/data
array[] = first value
array[] = second value
array[] = third value
```

You can **read**, **modify** and **write** it like so:

```js
import { writeFile , readFile } from 'node:fs/promises'
import { stringify , parse } from 'ini'

//  Read INI file as text

let text = await readFile(`./Original.ini`,{
    encoding : 'utf-8'
})

//  Parse text data to object

const config = parse(text)

//  Modify data object

config.scope = 'local'
config.database.database = 'use_another_database'
config.paths.default.tmpdir = '/tmp'
delete config.paths.default.datadir
config.paths.default.array.push('fourth value')

//  Stringify data object

text = stringify(config,{ 
    section : 'section' 
})

//  Write INI file as text

await writeFile(`./Modified.ini`,text)
```

The written file will contain the following:

```ini
[section]
scope=local
[section.database]
user=dbuser
password=dbpassword
database=use_another_database
[section.paths.default]
tmpdir=/tmp
array[]=first value
array[]=second value
array[]=third value
array[]=fourth value
```

## API

### Parse

Attempts to turn the given INI string into a nested data object.

```js
// You can also use `decode`
const object = parse(`<INI Text>`) 
```

### Stringify

Encodes the given data object as an INI formatted string.

```js
// You can also use `encode`
stringify(object,{

    /**
     *  Whether to insert spaces before & after `=`
     * 
     *  Disabled by default to have better 
     *  compatibility with old picky parsers.
     */

    whitespace : false ,

    /**
     *  Whether to align the `=` character for each section.
     *  -> Also enables the `whitespace` option
     */

    align : false ,

    /**
     *  Identifier to use for global items 
     *  and to prepend to all other sections.
     */

    section ,

    /**
     *  Whether to sort all sections & their keys alphabetically.
     */

    sort : false ,

    /**
     *  Whether to insert a newline after each section header.
     * 
     *  The TOSHIBA & FlashAir parser require this format. 
     */

    newline : false ,

    /**
     *  Which platforms line-endings should be used.
     * 
     *  win32 -> CR+LF
     *  other -> LF
     * 
     *  Default is the current platform
     */

    platform ,

    /**
     *  Whether to append `[]` to array keys.
     * 
     *  Some parsers treat duplicate names by themselves as arrays
     */

    bracketedArray : true

})
```

*For backwards compatibility any string passed as the*  
*options parameter is treated as the `section` option.*

```js
stringify(object,'section')
```

### Un / Escape

Turn the given string into a safe to  
use key or value in your INI file.

```js
safe(`"unsafe string"`) // -> \"unsafe string\"
```

Or reverse the process with:

```js
unsafe(`\\"safe string\\"`) // -> "safe string"
```

## Strict validation and environment comparison

The historical `parse`/`decode` API is intentionally lenient: malformed lines
are skipped, unknown keys are ignored, and values are loosely coerced. That is
still fully supported and unchanged. For configuration that has to be
identical across machines, this package additionally ships a strict,
line-aware layer that keeps the same decoded data shape but never swallows a
problem silently.

### `parseStrict(text, options)`

Returns `{ data, entries, issues, lines, raw, sections }`. Every tolerance the
lenient parser applies (a bare key, a duplicate key/section, a malformed line,
an invalid quoted value, a `__proto__` attempt) becomes an issue carrying the
1-based line number instead of disappearing. `data` is byte-for-byte the same
shape `parse(text)` would produce, so existing files keep working.

```js
const { parseStrict } = require('ini')

const parsed = parseStrict(text, { source: 'web-prod-01' })
for (const issue of parsed.issues) {
  console.log(issue.location()) // web-prod-01 line 7: db.host: ...
}
```

Options:

- `source`: label (machine/file name) attached to every issue.
- `bareKeys`: `'warn'` (default), `'error'`, or `'allow'` for keys without `=`.
- `bracketedArray`: same meaning as in `decode`.

### `validate(text, schema, options)` / `assertValid(...)`

Parses and checks the document against a schema that pins down required keys,
types and allowed values. A bare string such as `{ port: 'integer' }` is a
shorthand for `{ port: { type: 'integer' } }`.

```js
const schema = {
  allowUnknown: false,
  properties: {
    port: { type: 'integer', min: 1, max: 65535, required: true },
    enabled: { type: 'boolean', required: true },
    mode: { enum: ['dev', 'staging', 'prod'] },
    label: { type: 'string', minLength: 2, maxLength: 16, default: 'svc' },
    hosts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
    db: {
      type: 'object',
      properties: {
        host: { type: 'string', required: true, pattern: '^[a-z]' },
      },
    },
  },
}

const result = ini.validate(text, schema, { source: 'web-prod-01' })
if (!result.valid) {
  for (const issue of result.issues) {
    console.error(issue.location()) // machine, line, key and reason
  }
}

// Or throw an Aggregate-style ConfigValidationError with every problem:
ini.assertValid(text, schema)
```

Supported constraints: `type` (`string`, `number`, `integer`, `boolean`,
`null`, `array`, `object`), `required`, `default`, `min`/`max`,
`minLength`/`maxLength`, `pattern`, `enum`, and `minItems`/`maxItems` with
array `items`. Unknown keys are reported unless `allowUnknown: true` is set.
Every issue reports the exact line number.

### `compareEnvironments(documents, schema?, options?)`

Takes a map of environment name to INI text and reports **every** divergence:
different values, a key missing on some machines, plus any per-environment
parse or schema issues. Each mismatch names the key, every environment, the
line number on each machine and the value found there.

```js
const result = ini.compareEnvironments({
  'web-prod-01': text1,
  'web-prod-02': text2,
  'web-prod-03': text3,
}, schema)

if (!result.valid) {
  console.error(ini.formatReport(result))
}

// Throw if even one key differs:
ini.assertConsistent({ 'web-prod-01': text1, 'web-prod-02': text2 })
```

### Command line

The same checks are available as `ini-strict`, which exits non-zero on any
problem so it can gate deployments:

```sh
ini-strict validate --schema schema.js web1.ini web2.ini
ini-strict diff --schema schema.js web1=./web1.ini web2=./web2.ini web3=./web3.ini
```
