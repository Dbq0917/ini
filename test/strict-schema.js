const t = require('tap')
const ini = require('../lib/ini')
const { CODES } = require('../lib/issues')

const schema = {
  allowUnknown: false,
  properties: {
    port: { type: 'integer', min: 1, max: 65535, required: true },
    enabled: { type: 'boolean', required: true },
    label: { type: 'string', minLength: 2, maxLength: 8, default: 'svc' },
    mode: { enum: ['dev', 'staging', 'prod'] },
    ratio: { type: 'number', min: 0, max: 1 },
    hosts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
    db: {
      type: 'object',
      properties: {
        host: { type: 'string', required: true, pattern: '^[a-z]' },
        pool: { type: 'integer', min: 1, max: 100 },
      },
    },
  },
}

t.test('accepts a fully valid document and coerces types', (t) => {
  const text = `
port = 8080
enabled = true
mode = prod
ratio = 0.25
hosts[] = a
hosts[] = b
[db]
host = primary
pool = 10
`
  const result = ini.validate(text, schema, { source: 'host-a' })
  t.equal(result.valid, true)
  t.equal(result.data.port, 8080)
  t.type(result.data.port, 'number')
  t.equal(result.data.enabled, true)
  t.same(result.data.hosts, ['a', 'b'])
  t.equal(result.data.db.host, 'primary')
  t.equal(result.data.label, 'svc')
  t.end()
})

t.test('reports type, range, enum, pattern and unknown-key errors with lines', (t) => {
  const text = `
port = 8080x
enabled = maybe
mode = weird
ratio = 2
hosts[] = 1
[db]
host = 1bad
pool = 200
stray = nope
`
  const result = ini.validate(text, schema, { source: 'host-b' })
  t.equal(result.valid, false)
  const codes = result.issues.map(issue => issue.code)
  t.ok(codes.includes(CODES.TYPE_MISMATCH))
  t.ok(codes.includes(CODES.ENUM_MISMATCH))
  t.ok(codes.includes(CODES.OUT_OF_RANGE))
  t.ok(codes.includes(CODES.UNKNOWN_KEY))

  const portIssue = result.issues.find(issue => issue.path === 'port')
  t.equal(portIssue.line, 2)
  const unknown = result.issues.find(issue => issue.code === CODES.UNKNOWN_KEY)
  t.equal(unknown.path, 'db.stray')
  t.equal(unknown.line, 10)
  t.end()
})

t.test('flags missing required keys, including nested ones', (t) => {
  const result = ini.validate('port = 80\n', schema, { source: 'host-c' })
  const paths = result.issues.map(issue => issue.path)
  t.ok(paths.includes('enabled'))
  t.ok(paths.includes('db.host'))
  t.ok(result.issues.every(issue => issue.code === CODES.MISSING_KEY))
  t.end()
})

t.test('allows unknown keys when allowUnknown is set', (t) => {
  const relaxed = { ...schema, allowUnknown: true }
  const result = ini.validate('port = 80\nenabled = true\nfuture = x\n', relaxed)
  t.equal(result.issues.some(issue => issue.code === CODES.UNKNOWN_KEY), false)
  t.end()
})

t.test('assertValid throws a ConfigValidationError naming every problem', (t) => {
  t.throws(() => ini.assertValid('port = nope\n', schema), (error) => {
    t.equal(error.name, 'ConfigValidationError')
    t.ok(error.issues.length >= 2)
    t.match(error.message, /host-a|line/)
    return true
  })
  t.end()
})

t.test('string shorthand schema works for simple types', (t) => {
  const result = ini.validate('port = 8080\n', { properties: { port: 'integer' } })
  t.equal(result.valid, true)
  t.equal(result.data.port, 8080)
  t.end()
})
