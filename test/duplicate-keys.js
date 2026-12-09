const i = require('../')
const tap = require('tap')
const test = tap.test

const duplicate = 'host=old\nhost=new\n'

test('duplicate keys throw with source and every line', function (t) {
  const text = '[database]\nhost=old\nport=5432\nhost=new\n\n[paths]\na=/old\na=/new\n'
  let error
  try {
    i.decode(text, { file: 'config.ini' })
  } catch (err) {
    error = err
  }

  t.type(error, i.DuplicateKeyError)
  t.equal(error.code, 'DUPLICATE_KEY')
  t.equal(error.errno, 'EDUPLICATEKEY')
  t.equal(error.file, 'config.ini')
  t.equal(error.filename, 'config.ini')
  t.equal(error.key, 'host')
  t.equal(error.section, 'database')
  t.equal(error.firstLine, 2)
  t.equal(error.line, 4)
  t.same(error.lines, [2, 4])
  t.equal(error.duplicates.length, 2)
  t.same(error.duplicates[1].lines, [7, 8])
  t.equal(error.location(), error.message)
  t.same(error.toJSON(), {
    code: 'DUPLICATE_KEY',
    message: error.message,
    source: 'config.ini',
    duplicates: error.duplicates,
  })
  t.match(error.message, /config\.ini/)
  t.match(error.message, /lines 2 and 4/)
  t.match(error.message, /paths/)
  t.end()
})

test('choose first or last duplicate', function (t) {
  t.same(i.decode(duplicate, { duplicateKeys: 'first' }), { host: 'old' })
  t.same(i.decode(duplicate, { duplicateKeys: 'last' }), { host: 'new' })
  t.same(i.decode(duplicate, { keep: 'first' }), { host: 'old' })
  t.same(i.decode(duplicate, { keepDuplicateKeys: 'last' }), { host: 'new' })
  t.end()
})

test('duplicate selection by index, line and occurrence', function (t) {
  const text = 'host=one\nhost=two\nhost=three\n'
  t.same(i.decode(text, { duplicateKeys: 1 }), { host: 'two' })
  t.same(i.decode(text, { duplicateKeys: -1 }), { host: 'three' })
  t.same(i.decode(text, { duplicateKeys: { line: 1 } }), { host: 'one' })
  t.same(i.decode(text, { duplicateKeys: { keep: 'last' } }), { host: 'three' })
  t.same(i.decode(text, { duplicateKeys: { policy: 'first' } }), { host: 'one' })
  t.same(i.decode(text, { duplicateKeys: { action: 'first' } }), { host: 'one' })
  const occurrence = i.findDuplicateKeys(text)[0].occurrences[1]
  t.same(i.decode(text, { duplicateKeys: { occurrence } }), { host: 'two' })
  t.same(i.decode(text, { duplicateKeys: { index: 1 } }), { host: 'two' })
  t.end()
})

test('callback can choose per duplicate key', function (t) {
  const text = '[a]\nx=1\nx=2\n[b]\ny=3\ny=4\n'
  const seen = []
  const data = i.decode(text, {
    onDuplicateKey: group => {
      seen.push(group.path)
      return group.key === 'x' ? 'first' : 'last'
    },
  })
  t.same(data, { a: { x: '1' }, b: { y: '4' } })
  t.same(seen, ['a.x', 'b.y'])

  const twoArg = i.decode('x=1\nx=2\n', {
    onDuplicate: (key, lines) => lines[0] === 1 ? 'last' : 'first',
  })
  t.same(twoArg, { x: '2' })

  const functionPolicy = i.decode(text, {
    duplicateKeys: group => group.key === 'x' ? 'first' : 'last',
  })
  t.same(functionPolicy, { a: { x: '1' }, b: { y: '4' } })
  t.end()
})

test('case differing keys are distinct by default', function (t) {
  t.same(i.decode('Host=one\nhost=two\n'), { Host: 'one', host: 'two' })
  t.same(i.findDuplicateKeys('Host=one\nhost=two\n'), [])
  t.end()
})

test('case differing keys can be treated as one key', function (t) {
  const text = 'Host=one\nhost=two\n'
  const duplicates = i.findDuplicateKeys(text, { caseSensitiveKeys: false })
  t.equal(duplicates.length, 1)
  t.same(duplicates[0].lines, [1, 2])
  t.same(duplicates[0].keys, ['Host', 'host'])
  t.same(i.decode(text, { caseSensitiveKeys: false, duplicateKeys: 'first' }), { Host: 'one' })
  t.same(i.decode(text, { caseSensitiveKeys: false, duplicateKeys: 'last' }), { host: 'two' })
  t.same(i.findDuplicateKeys(text, { caseSensitive: false })[0].lines, [1, 2])
  t.same(i.decode(text, { caseInsensitive: true, duplicateKeys: 'first' }), { Host: 'one' })
  t.same(i.decode(text, { ignoreCase: true, duplicateKeys: 'last' }), { host: 'two' })
  t.end()
})

test('same key in different sections is not a duplicate', function (t) {
  const text = '[a]\nport=1\n[b]\nport=2\n'
  t.same(i.decode(text), { a: { port: '1' }, b: { port: '2' } })
  t.same(i.findDuplicateKeys(text), [])
  t.end()
})

test('bracketed arrays still allow repeated keys', function (t) {
  const text = 'ar[]=1\nar[]=2\nar=3\nar=4\n'
  t.same(i.decode('ar[]=1\nar[]=2\n'), { ar: ['1', '2'] })
  t.same(i.findDuplicateKeys('ar[]=1\nar[]=2\n'), [])
  t.same(i.findDuplicateKeys(text).map(group => group.lines), [[3, 4]])
  t.end()
})

test('bracketedArray false keeps the legacy duplicate-as-array behavior', function (t) {
  const text = '[a]\nport=1\n[b]\nport=2\n'
  t.same(i.decode(text, { bracketedArray: false }), {
    a: { port: '1' },
    b: { port: ['2'] },
  })
  t.same(i.findDuplicateKeys(text, { bracketedArray: false }), [])
  t.end()
})

test('line numbers account for comments and blank lines', function (t) {
  const text = '; comment\r\n\r\n[db]\r\nhost=old\r\n# comment\r\nhost=new\r\n'
  const duplicates = i.findDuplicateKeys(text, { source: 'crlf.ini' })
  t.equal(duplicates[0].lines[0], 4)
  t.equal(duplicates[0].lines[1], 6)
  t.equal(duplicates[0].source, 'crlf.ini')
  t.end()
})

test('find, check and assert helpers', function (t) {
  t.same(i.findDuplicateKeys('x=1\n'), [])
  t.same(i.detectDuplicateKeys('x=1\nx=2\n')[0].lines, [1, 2])
  t.same(i.scanDuplicateKeys('x=1\nx=2\n')[0].lines, [1, 2])

  const checked = i.checkDuplicateKeys('x=1\nx=2\n', { source: 'check.ini' })
  t.equal(checked.valid, false)
  t.equal(checked.duplicates.length, 1)
  t.equal(checked.source, 'check.ini')
  t.type(checked.error, i.DuplicateKeyError)

  const clean = i.checkDuplicateKeys('x=1\n', { source: 'clean.ini' })
  t.equal(clean.valid, true)
  t.same(clean.duplicates, [])
  t.equal(clean.error, null)
  t.equal(i.checkDuplicateKeys('x=1\n').valid, true)

  t.throws(() => i.assertNoDuplicateKeys('x=1\nx=2\n', { source: 'assert.ini' }),
    i.DuplicateKeyError)
  t.notOk(i.assertNoDuplicateKeys('x=1\n'))
  t.end()
})

test('invalid selections are rejected', function (t) {
  t.throws(() => i.decode(duplicate, { duplicateKeys: 'middle' }), TypeError)
  t.throws(() => i.decode(duplicate, { duplicateKeys: 99 }), TypeError)
  t.throws(() => i.decode(duplicate, { duplicateKeys: { line: 99 } }), TypeError)
  t.throws(() => i.decode(duplicate, { duplicateKeys: 'error' }), i.DuplicateKeyError)
  t.throws(() => i.decode(duplicate, { throwOnDuplicateKeys: true }), i.DuplicateKeyError)
  t.throws(() => i.decode(duplicate, { allowDuplicateKeys: false }), i.DuplicateKeyError)
  t.same(i.decode(duplicate, { duplicateKeys: 'legacy' }), { host: 'new' })
  t.same(i.decode(duplicate, { duplicateKeys: false }), { host: 'new' })
  t.same(i.decode(duplicate, { allowDuplicateKeys: true }), { host: 'new' })
  t.same(i.decode(duplicate, { throwOnDuplicateKeys: false }), { host: 'new' })
  t.end()
})

test('DuplicateKeyError can be constructed from one group', function (t) {
  const group = i.findDuplicateKeys('x=1\nx=2\n')[0]
  const singleLine = {
    ...group,
    lines: [1],
    occurrences: [group.occurrences[0]],
  }
  const error = new i.DuplicateKeyError(singleLine)
  t.equal(error.line, 1)
  t.equal(error.firstLine, 1)
  t.same(error.lines, [1])
  t.match(error.message, /Duplicate key "x"/)
  t.end()
})

test('ten thousand files stay under one second and report every duplicate', function (t) {
  const start = process.hrtime.bigint()
  let duplicates = 0
  for (let file = 0; file < 10000; file++) {
    const text = file % 2 === 0 ? 'host=old\nhost=new\n' : 'host=old\nport=8080\n'
    const result = i.checkDuplicateKeys(text, { source: `file-${file}.ini` })
    if (!result.valid) {
      duplicates++
    }
  }
  const elapsed = Number(process.hrtime.bigint() - start) / 1e6
  t.equal(duplicates, 5000)
  t.ok(elapsed < 1000, `scanned 10000 files in ${elapsed.toFixed(1)}ms`)
  t.end()
})
