const t = require('tap')
const ini = require('../lib/ini')
const { CODES } = require('../lib/issues')

t.test('returns no differences for identical environments', (t) => {
  const text = 'port = 8080\n[db]\nhost = primary\n'
  const result = ini.compareEnvironments({
    'web-01': text,
    'web-02': text,
    'web-03': text,
  })
  t.equal(result.differences.length, 0)
  t.equal(result.valid, true)
  t.end()
})

t.test('names the key, every environment, line number and differing values', (t) => {
  const result = ini.compareEnvironments({
    'web-01': 'port = 8080\nenabled = true\n',
    'web-02': 'port = 8080\nenabled = false\n',
    'web-03': 'port = 9090\nenabled = true\n',
  })
  t.equal(result.differences.length, 2)
  const port = result.differences.find(diff => diff.path === 'port')
  t.same(port.envs, ['web-01', 'web-02', 'web-03'])
  t.equal(port.line['web-03'], 1)
  t.equal(port.value['web-03'], '9090')
  t.match(port.message, /web-01.*web-02.*web-03/)
  t.end()
})

t.test('treats a key missing on some machines as a mismatch', (t) => {
  const result = ini.compareEnvironments({
    'web-01': 'port = 8080\npool = 5\n',
    'web-02': 'port = 8080\n',
  })
  const pool = result.differences.find(diff => diff.path === 'pool')
  t.ok(pool)
  t.equal(pool.code, CODES.ENV_MISMATCH)
  t.match(pool.message, /web-02: <missing>/)
  t.end()
})

t.test('assertConsistent throws on any divergence', (t) => {
  t.throws(() => ini.assertConsistent({
    'web-01': 'port = 8080\n',
    'web-02': 'port = 9090\n',
  }), (error) => {
    t.equal(error.name, 'ConfigValidationError')
    t.equal(error.issues.length, 1)
    return true
  })
  t.end()
})

t.test('combines schema validation with the environment diff', (t) => {
  const schema = {
    properties: {
      port: { type: 'integer', min: 1, max: 65535, required: true },
    },
  }
  const result = ini.compareEnvironments({
    'web-01': 'port = 8080\n',
    'web-02': 'port = nope\n',
  }, schema)
  t.ok(result.issues.some(issue => issue.code === CODES.TYPE_MISMATCH))
  t.ok(result.issues.some(issue => issue.code === CODES.ENV_MISMATCH))
  t.equal(result.valid, false)
  t.end()
})

t.test('never misses a mismatch: mutate one copy of a large shared document', (t) => {
  const lines = []
  for (let i = 0; i < 500; i++) {
    lines.push(`key${i} = value${i}`)
  }
  const base = lines.join('\n')
  const documents = { 'web-01': base, 'web-02': base, 'web-03': base }
  // Change one single key on each of three machines; each must be reported.
  documents['web-01'] = documents['web-01'].replace('key42 = value42', 'key42 = DRIFT-1')
  documents['web-02'] = documents['web-02'].replace('key123 = value123', 'key123 = DRIFT-2')
  documents['web-03'] = documents['web-03'].replace('key300 = value300', 'key300 = DRIFT-3')
  const result = ini.compareEnvironments(documents)
  const drifted = result.differences.map(diff => diff.path).sort()
  t.same(drifted, ['key123', 'key300', 'key42'])
  t.end()
})

t.test('performance: 5000 keys parse and validate within the agreed budget', (t) => {
  const lines = []
  const properties = {}
  for (let i = 0; i < 5000; i++) {
    lines.push(`key${i} = ${i}`)
    properties[`key${i}`] = { type: 'integer', min: 0, max: 10000 }
  }
  const document = lines.join('\n')
  const schema = { properties }

  const start = process.hrtime.bigint()
  const result = ini.validate(document, schema)
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6

  t.equal(result.valid, true)
  t.ok(elapsedMs < 2000, `validation took ${elapsedMs.toFixed(1)}ms, budget is 2000ms`)
  t.end()
})
