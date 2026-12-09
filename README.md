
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

#### Duplicate keys

Repeating the same key inside one section is an error. Parsing stops with a
`DuplicateKeyError` that names the source and every line where the key occurs:

```js
parse(`
[database]
host = db-old
host = db-new
`, { source: 'production.ini' })
// DuplicateKeyError: Duplicate key "host" in section "[database]"
// in "production.ini" at lines 3 and 4
```

Pass `source` (or `file`) when the text came from a file. The error exposes
`source`, `key`, `section`, `firstLine`, `line`, `lines`, and `occurrences`; for
several duplicate keys it also exposes `duplicates`, one entry per key.

`bracketedArray` is unchanged: repeated `key[]` entries make an array and are
not reported as duplicate keys.

To resolve a duplicate, select one occurrence explicitly:

```js
parse(text, { duplicateKeys: 'first' }) // keep the first value
parse(text, { duplicateKeys: 'last' })  // keep the last value
parse(text, { duplicateKeys: 1 })       // keep occurrence index 1
parse(text, { duplicateKeys: { line: 4 } })
```

For per-key decisions use a callback. Return `'first'`, `'last'`, an
occurrence index, or `{ line }`:

```js
parse(text, {
  source: 'production.ini',
  onDuplicateKey: ({ key, section, lines }) => lines.length > 2 ? 'first' : 'last',
})
```

Keys are **case-sensitive by default**, so `Host` and `host` are two distinct
keys. Set `caseSensitiveKeys: false` (or `caseInsensitive: true`) to treat them
as the same key; the selected occurrence's spelling is used in the result.

Without a selection, duplicate keys throw. Existing input without duplicate
keys parses exactly as before. `bracketedArray: false` keeps its historical
duplicate-as-array behavior unless a duplicate policy is passed explicitly.

For batch checks without throwing:

```js
const result = checkDuplicateKeys(text, { source: 'app.ini' })
// { valid, duplicates, issues, source, error }

const duplicates = findDuplicateKeys(text, { source: 'app.ini' })
assertNoDuplicateKeys(text, { source: 'app.ini' })
```

The scan is linear in the number of lines and keeps no global cross-file
state, so each file can be checked independently.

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
