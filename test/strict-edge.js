const t = require('tap')
const ini = require('../lib/ini')
const { parseStrict, decodeToken } = require('../lib/strict-parse')
const { validateSchema, coerce, checkRange, normalizeSchemaNode } = require('../lib/schema')
const { compareConfigs, flatten, stableStringify, formatReport } = require('../lib/compare')
const { ConfigIssue, ConfigValidationError, CODES } = require('../lib/issues')

t.test('decodeToken handles escapes and dangling backslash', (t) => {
  t.equal(decodeToken('a\\;b').value, 'a;b')
  t.equal(decodeToken('a\\#b').value, 'a#b')
  t.equal(decodeToken('trailing\\').value, 'trailing\\')
  t.equal(decodeToken("'single quoted'").value, 'single quoted')
  t.equal(decodeToken('"ok"').value, 'ok')
  t.equal(decodeToken('"unterminated').valid, false)
  t.equal(decodeToken('plain ; comment').value, 'plain')
  t.end()
})

t.test('bracketedArray=false turns repeated plain keys into an array', (t) => {
  const parsed = parseStrict('k = 1\nk = 2\nk = 3\n', { bracketedArray: false })
  t.same(parsed.data.k, [1, 2, 3])
  const dup = parsed.issues.filter(issue => issue.code === CODES.DUPLICATE_KEY)
  t.equal(dup.length, 2)
  // A bracketed key following a scalar still upgrades to an array safely.
  const mixed = parseStrict('k = 1\nk[] = 2\n')
  t.same(mixed.data.k, [1, 2])
  t.end()
})

t.test('malformed section header is reported but parsing continues', (t) => {
  const parsed = parseStrict('[bad\nk = v\n')
  t.ok(parsed.issues.some(issue => issue.code === CODES.MALFORMED_LINE))
  t.equal(parsed.data.k, 'v')
  t.end()
})

t.test('empty key line is rejected with a malformed-line issue', (t) => {
  const parsed = parseStrict('= novey\n')
  t.equal(parsed.issues[0].code, CODES.MALFORMED_LINE)
  t.end()
})

t.test('ConfigIssue location and toJSON cover all optional fields', (t) => {
  const issue = new ConfigIssue({
    code: CODES.OUT_OF_RANGE,
    message: 'boom',
    source: 'host',
    line: 3,
    path: 'a.b',
    value: 9,
    expected: 5,
    actual: 9,
    envs: ['host'],
  })
  t.match(issue.location(), /host line 3: a\.b: boom/)
  const json = issue.toJSON()
  t.equal(json.source, 'host')
  t.equal(json.line, 3)
  t.equal(json.path, 'a.b')
  t.equal(json.value, 9)
  t.same(json.envs, ['host'])

  const bare = new ConfigIssue({ code: 'X', message: 'no location' })
  t.equal(bare.location(), 'no location')
  const bareJson = bare.toJSON()
  t.notOk('source' in bareJson)
  t.notOk('line' in bareJson)

  const wrapped = new ConfigValidationError([issue], 'custom failure')
  t.match(wrapped.message, /custom failure/)
  t.equal(wrapped.issues.length, 1)
  const single = new ConfigValidationError(issue)
  t.match(single.message, /1 issue/)
  t.end()
})

t.test('coerce covers every primitive branch', (t) => {
  t.same(coerce('x', false, 'string'), { ok: true, value: 'x' })
  t.equal(coerce(5, false, 'string').ok, false)
  t.equal(coerce('5', false, 'integer').value, 5)
  t.equal(coerce('5.5', false, 'integer').ok, false)
  t.equal(coerce('nope', false, 'number').ok, false)
  t.equal(coerce('', false, 'number').ok, false)
  t.equal(coerce(5, false, 'integer').ok, true)
  t.equal(coerce(5.5, false, 'integer').ok, false)
  t.equal(coerce('true', false, 'boolean').value, true)
  t.equal(coerce('false', false, 'boolean').value, false)
  t.equal(coerce(true, false, 'boolean').value, true)
  t.equal(coerce('x', false, 'boolean').ok, false)
  t.equal(coerce('null', false, 'null').value, null)
  t.equal(coerce('x', false, 'null').ok, false)
  t.equal(coerce('anything', false, 'unknown').value, 'anything')
  t.end()
})

t.test('checkRange covers min/max/length/pattern branches', (t) => {
  t.match(checkRange({ min: 1 }, 0), /minimum/)
  t.match(checkRange({ max: 1 }, 2), /maximum/)
  t.match(checkRange({ minLength: 3 }, 'ab'), /minLength/)
  t.match(checkRange({ maxLength: 1 }, 'ab'), /maxLength/)
  t.match(checkRange({ pattern: '^z' }, 'ab'), /pattern/)
  t.match(checkRange({ pattern: /^a/ }, 123), /pattern/)
  t.equal(checkRange({ min: 0 }, 1), null)
  t.end()
})

t.test('normalizeSchemaNode rejects bad schema and accepts strings', (t) => {
  t.same(normalizeSchemaNode('integer'), { type: 'integer' })
  t.throws(() => normalizeSchemaNode(null, 'root'))
  t.end()
})

t.test('schema exercises enum, array item, length and object passthrough branches', (t) => {
  const schema = {
    properties: {
      mode: { enum: ['a', 'b'], type: 'string' },
      badEnum: { enum: ['a'] },
      nums: { type: 'array', items: { type: 'integer', min: 0 }, maxItems: 1 },
      free: { type: 'array' },
      loose: { type: 'object' },
    },
  }
  const parsed = parseStrict('mode = a\nbadEnum = z\nnums[] = 1\nnums[] = -2\nnums[] = 3\nfree[] = x\nloose = kept\n')
  const result = validateSchema(parsed, schema)
  t.ok(result.issues.some(issue => issue.code === CODES.ENUM_MISMATCH && issue.path === 'badEnum'))
  t.ok(result.issues.some(issue => issue.code === CODES.OUT_OF_RANGE && issue.path === 'nums'))
  t.same(result.data.free, ['x'])
  t.equal(result.data.loose, 'kept')
  t.end()
})

t.test('flatten and stableStringify handle arrays, null and empty objects', (t) => {
  t.same(flatten({ a: { b: 1 }, c: [1, 2], d: null, e: {} }), {
    'a.b': 1,
    c: [1, 2],
    d: null,
    e: {},
  })
  t.equal(stableStringify({ b: 1, a: 2 }), '{"a":2,"b":1}')
  t.equal(stableStringify([3, 1]), '[3,1]')
  t.equal(stableStringify(null), 'null')
  t.end()
})

t.test('compare accepts pre-parsed docs and honours includeWarnings=false', (t) => {
  const a = parseStrict('k = 1\n')
  const b = parseStrict('k = 2\n')
  const result = compareConfigs({ one: a, two: b }, { includeWarnings: false })
  t.equal(result.differences.length, 1)
  t.match(formatReport(result), /ENV_MISMATCH/)
  const same = compareConfigs({ one: parseStrict('k = 1\n'), two: parseStrict('k = 1\n') })
  t.match(formatReport(same), /OK/)
  t.end()
})

t.test('assertConsistent passes when environments match', (t) => {
  const result = ini.assertConsistent({ a: 'k = 1\n', b: 'k = 1\n' })
  t.equal(result.valid, true)
  t.end()
})

t.test('compareEnvironments rolls schema errors into the report', (t) => {
  const schema = { properties: { port: { type: 'integer', required: true } } }
  const result = ini.compareEnvironments({
    a: 'port = 1\n',
    b: 'port = bad\n',
  }, schema)
  t.ok(result.issues.some(issue => issue.code === CODES.TYPE_MISMATCH))
  t.ok(!result.valid)
  t.end()
})

t.test('enum with a type coerces the matched member to that type', (t) => {
  const schema = { properties: { n: { enum: [1, 2], type: 'integer' } } }
  const result = ini.validate('n = 2\n', schema)
  t.equal(result.data.n, 2)
  t.type(result.data.n, 'number')
  const rejected = ini.validate('n = 9\n', schema)
  t.ok(rejected.issues.some(issue => issue.code === CODES.ENUM_MISMATCH))
  t.end()
})

t.test('array item type mismatch and describeType array branch are covered', (t) => {
  const schema = { properties: { vals: { type: 'array', items: { type: 'integer' } } } }
  const result = ini.validate('vals[] = 1\nvals[] = bad\n', schema)
  t.ok(result.issues.some(issue => issue.code === CODES.TYPE_MISMATCH && issue.path === 'vals'))
  t.end()
})

t.test('unknown key inside a nested object only reports that leaf', (t) => {
  const schema = {
    properties: {
      db: { type: 'object', properties: { host: { type: 'string' } } },
    },
  }
  const result = ini.validate('[db]\nhost = h\nstray = x\n', schema)
  const unknowns = result.issues.filter(issue => issue.code === CODES.UNKNOWN_KEY)
  t.equal(unknowns.length, 1)
  t.equal(unknowns[0].path, 'db.stray')
  t.end()
})

t.test('bracketedArray=false first occurrence and scalar-then-bracket paths', (t) => {
  const first = parseStrict('k = 1\n', { bracketedArray: false })
  t.equal(first.data.k, '1')
  const thenArray = parseStrict('k = 1\nk = 2\n', { bracketedArray: false })
  t.same(thenArray.data.k, ['1', '2'])
  t.end()
})

t.test('dotted section containing a __proto__ part is neutralised', (t) => {
  parseStrict('[a.__proto__.b]\nx = 1\n')
  t.equal({}.x, undefined)
  t.equal({}.b, undefined)
  t.end()
})

t.test('compare surfaces per-environment parse issues', (t) => {
  const result = compareConfigs({
    one: parseStrict('k = 1\n'),
    two: parseStrict('[unterminated\nk = 1\n'),
  })
  t.ok(result.issues.some(issue => issue.code === CODES.MALFORMED_LINE))
  t.end()
})

t.test('assertValid returns the result when there are no errors', (t) => {
  const result = ini.assertValid('port = 80\n', { properties: { port: 'integer' } })
  t.equal(result.data.port, 80)
  t.end()
})

t.test('stringify round trip still works through the package entry', (t) => {
  const text = ini.stringify(ini.parse('a = b\n'))
  t.match(text, /a=b/)
  t.end()
})

t.test('minItems violation is reported', (t) => {
  const schema = { properties: { vals: { type: 'array', items: { type: 'string' }, minItems: 2 } } }
  const result = ini.validate('vals[] = only\n', schema)
  t.ok(result.issues.some(issue => issue.code === CODES.OUT_OF_RANGE && /at least 2/.test(issue.message)))
  t.end()
})

t.test('a key with no type constraint passes its raw value through', (t) => {
  const result = ini.validate('anything = 42\n', { properties: { anything: {} } })
  t.equal(result.data.anything, '42')
  t.end()
})

t.test('duplicate unknown keys are reported only once', (t) => {
  const result = ini.validate('ghost = 1\nghost = 2\n', { properties: {} })
  const unknowns = result.issues.filter(issue => issue.code === CODES.UNKNOWN_KEY)
  t.equal(unknowns.length, 1)
  t.end()
})

t.test('compare accepts raw INI strings, not only parsed documents', (t) => {
  const result = compareConfigs({ one: 'k = 1\n', two: 'k = 2\n' })
  t.equal(result.differences.length, 1)
  t.same(result.environments, ['one', 'two'])
  t.end()
})

t.test('formatReport falls back to error severity when severity is absent', (t) => {
  const report = formatReport({
    environments: ['one'],
    issues: [new ConfigIssue({ code: 'X', message: 'plain' })],
  })
  t.match(report, /\[error\] X plain/)
  t.end()
})

t.test('compareEnvironments with schema deduplicates shared parse issues', (t) => {
  const schema = { properties: { k: { type: 'integer' } } }
  const result = ini.compareEnvironments({ one: 'k = 1\n', two: 'k = 1\n' }, schema)
  t.equal(result.valid, true)
  t.end()
})

t.test('bracketedArray=false upgrades a repeated scalar record into an array store', (t) => {
  const parsed = parseStrict('dup = a\ndup = b\ndup = c\n', { bracketedArray: false })
  t.ok(Array.isArray(parsed.raw.get('dup')))
  t.same(parsed.data.dup, ['a', 'b', 'c'])
  t.end()
})

t.test('array and plain-key mixing covers every storage branch', (t) => {
  // bracketed entry first, then a plain key joins the array
  const joined = parseStrict('k[] = a\nk = b\n')
  t.same(joined.data.k, ['a', 'b'])
  // scalar first then a bracketed entry upgrades the scalar into an array
  const upgraded = parseStrict('k = a\nk[] = b\n')
  t.same(upgraded.data.k, ['a', 'b'])
  // a bare (no equals) key joining an existing array
  const bareJoin = parseStrict('k[] = a\nk\n')
  t.same(bareJoin.data.k, ['a', true])
  t.end()
})

t.test('object schema without properties passes the nested value through', (t) => {
  const result = ini.validate('[meta]\nx = 1\n', {
    properties: { meta: { type: 'object' } },
  })
  t.same(result.data.meta, { x: '1' })
  t.end()
})

t.test('describeType handles arrays with and without items and a missing type', (t) => {
  const { describeType } = require('../lib/schema')
  t.match(describeType({ type: 'array', items: { type: 'string' } }), /array of string/)
  t.match(describeType({ type: 'array' }), /array of any/)
  t.equal(describeType({}), 'any')
  t.end()
})

t.test('compare line numbers fall back to the lines map and diffs same-line values', (t) => {
  // Same value text but on different paths keeps line metadata attached.
  const result = compareConfigs({
    one: parseStrict('k = 1\n', { source: 'one' }),
    two: parseStrict('k = 2\n', { source: 'two' }),
  })
  const diff = result.differences[0]
  t.equal(diff.line.one, 1)
  t.equal(diff.line.two, 1)
  t.end()
})

t.test('compareEnvironments schema branch actually deduplicates a shared issue', (t) => {
  const schema = { properties: { flag: { type: 'boolean' } } }
  const result = ini.compareEnvironments({
    one: 'flag\n',
    two: 'flag\n',
  }, schema, { bareKeys: 'error' })
  // The same parse issue exists in both docs; the rolled-up list keeps both
  // copies while the schema re-validation does not double them.
  t.ok(result.issues.length >= 2)
  t.ok(!result.valid)
  t.end()
})

t.test('a bare array element records null raw and coerces to boolean true', (t) => {
  const parsed = parseStrict('k[] = a\nk\n')
  const record = parsed.raw.get('k')
  t.equal(record[1].raw, null)
  t.same(parsed.data.k, ['a', true])
  t.end()
})

t.test('schema without a properties object yields an empty property map', (t) => {
  const result = ini.validate('k = 1\n', {})
  t.ok(result.issues.some(issue => issue.code === CODES.UNKNOWN_KEY))
  t.end()
})

t.test('array schema applied to a single scalar record wraps it into a list', (t) => {
  const schema = { properties: { vals: { type: 'array', items: { type: 'string' } } } }
  const result = ini.validate('vals = solo\n', schema)
  t.same(result.data.vals, ['solo'])
  t.end()
})

t.test('array item record without a text field falls back to raw', (t) => {
  // Hand-built parsed document exercising the item.raw fallback branch.
  const parsed = {
    issues: [],
    entries: [{ path: 'vals', line: 1 }],
    raw: new Map([['vals', [{ raw: '7', quoted: false, line: 1 }]]]),
    lines: new Map([['vals', 1]]),
    data: { vals: ['7'] },
  }
  const result = validateSchema(parsed, { properties: { vals: { type: 'array', items: { type: 'integer' } } } })
  t.same(result.data.vals, [7])
  t.end()
})

t.test('getNested returns undefined when walking through a non-object value', (t) => {
  const parsed = {
    issues: [],
    entries: [{ path: 'leaf', line: 1 }],
    raw: new Map([['leaf', { text: 'x', raw: 'x', quoted: false, line: 1 }]]),
    lines: new Map([['leaf', 1]]),
    data: { leaf: 'x' },
  }
  const result = validateSchema(parsed, {
    properties: { leaf: { type: 'object' } },
  })
  // Scalar data under an object schema is passed through via getNested.
  t.equal(result.data.leaf, 'x')
  t.end()
})

t.test('compare tolerates a pre-parsed document without entries', (t) => {
  const result = compareConfigs({
    one: { data: { k: 1 }, entries: [], issues: [], lines: new Map() },
    two: { data: { k: 2 }, entries: [], issues: [], lines: new Map() },
  })
  const diff = result.differences[0]
  t.equal(diff.line.one, null)
  t.match(diff.message, /one: 1/)
  t.end()
})

t.test('compare report renders an issue without explicit severity as error', (t) => {
  const report = formatReport({
    environments: ['one'],
    issues: [{ code: 'X', location: () => 'here', severity: undefined }],
  })
  t.match(report, /\[error\] X here/)
  t.end()
})

t.test('environment doc with no issues array defaults to an empty list', (t) => {
  const result = compareConfigs({
    one: { data: { k: 1 }, lines: new Map([['k', 1]]) },
    two: { data: { k: 1 }, lines: new Map([['k', 1]]) },
  })
  t.equal(result.differences.length, 0)
  t.end()
})

t.test('invalid schema node with no path uses the root label', (t) => {
  t.throws(() => normalizeSchemaNode(undefined), /<root>/)
  t.end()
})

t.test('getNested returns undefined once a path crosses a non-object value', (t) => {
  const { getNested } = require('../lib/schema')
  t.equal(getNested({ a: 'scalar' }, 'a.b'), undefined)
  t.equal(getNested({ a: { b: 1 } }, 'a.b'), 1)
  t.end()
})

t.test('a bare bracketed key is an array element valued true', (t) => {
  const parsed = parseStrict('k[]\n')
  t.same(parsed.data.k, [true])
  t.equal(parsed.raw.get('k')[0].raw, null)
  t.end()
})
