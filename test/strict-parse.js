const t = require('tap')
const fs = require('node:fs')
const path = require('node:path')
const ini = require('../lib/ini')
const { parseStrict } = require('../lib/strict-parse')
const { CODES } = require('../lib/issues')

const read = (name) => fs.readFileSync(path.resolve(__dirname, 'fixtures', name), 'utf8')

t.test('produces the exact same data shape as the legacy decoder', (t) => {
  for (const fixture of ['foo.ini', 'duplicate.ini']) {
    const text = read(fixture)
    for (const opt of [{}, { bracketedArray: false }]) {
      t.same(parseStrict(text, opt).data, ini.parse(text, opt), `${fixture} ${JSON.stringify(opt)}`)
    }
  }
  t.end()
})

t.test('records 1-based line numbers for every entry', (t) => {
  const parsed = parseStrict('a = 1\n[b]\nc = 2\n', { source: 'host-a' })
  t.equal(parsed.lines.get('a'), 1)
  t.equal(parsed.lines.get('b.c'), 3)
  t.same(parsed.entries.map(entry => entry.path), ['a', 'b.c'])
  t.end()
})

t.test('flags malformed lines instead of silently skipping them', (t) => {
  const parsed = parseStrict('good = 1\n[unterminated\n')
  const issue = parsed.issues.find(item => item.code === CODES.MALFORMED_LINE)
  t.ok(issue)
  t.equal(issue.line, 2)
  t.end()
})

t.test('flags bare keys with a warning by default and errors in strict mode', (t) => {
  const warned = parseStrict('flag\n')
  t.equal(warned.issues[0].code, CODES.BARE_KEY)
  t.equal(warned.issues[0].severity, 'warning')
  t.equal(warned.data.flag, true)

  const errored = parseStrict('flag\n', { bareKeys: 'error' })
  t.equal(errored.issues[0].severity, 'error')

  const allowed = parseStrict('flag\n', { bareKeys: 'allow' })
  t.equal(allowed.issues.length, 0)
  t.end()
})

t.test('reports duplicate keys and sections with line numbers', (t) => {
  const parsed = parseStrict('k = 1\nk = 2\n[s]\nx = 1\n[s]\ny = 2\n')
  const dupKey = parsed.issues.find(item => item.code === CODES.DUPLICATE_KEY)
  t.equal(dupKey.line, 2)
  t.equal(dupKey.path, 'k')
  const dupSection = parsed.issues.find(item => item.code === CODES.DUPLICATE_SECTION)
  t.equal(dupSection.line, 5)
  t.equal(dupSection.path, 's')
  t.end()
})

t.test('keeps legacy true/false/null coercion but retains raw tokens', (t) => {
  const parsed = parseStrict('a = true\nb = false\nc = null\nd = true-ish\n')
  t.equal(parsed.data.a, true)
  t.equal(parsed.data.b, false)
  t.equal(parsed.data.c, null)
  t.equal(parsed.data.d, 'true-ish')
  t.equal(parsed.raw.get('a').raw, true)
  t.end()
})

t.test('rejects __proto__ pollution attempts with an issue', (t) => {
  const parsed = parseStrict('__proto__ = x\n[__proto__]\npolluted = 1\n')
  t.equal(parsed.issues.filter(item => item.code === CODES.FORBIDDEN_KEY).length, 2)
  t.equal({}.polluted, undefined)
  t.end()
})

t.test('recovers invalid quoted text instead of dropping it quietly', (t) => {
  const parsed = parseStrict('a = "broken\n')
  t.equal(parsed.issues[0].code, CODES.INVALID_VALUE)
  t.equal(parsed.issues[0].line, 1)
  t.end()
})
