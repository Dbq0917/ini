const i = require('../')
const tap = require('tap')
const test = tap.test
const fs = require('fs')
const path = require('path')

const fixture = path.resolve(__dirname, './fixtures/duplicate.ini')
const data = fs.readFileSync(fixture, 'utf8')

tap.cleanSnapshot = s => s.replace(/\r\n/g, '\n')

test('decode with duplicate properties', function (t) {
  let error
  try {
    i.decode(data, { source: fixture })
  } catch (err) {
    error = err
  }
  t.type(error, i.DuplicateKeyError)
  t.equal(error.code, 'DUPLICATE_KEY')
  t.equal(error.source, fixture)
  t.equal(error.key, 'brr')
  t.same(error.lines, [6, 7, 8, 9])
  t.equal(error.firstLine, 6)
  t.equal(error.line, 7)
  t.match(error.message, /brr/)
  t.match(error.message, /6, 7, 8, and 9/)
  t.end()
})

test('encode with duplicate properties', function (t) {
  const e = i.encode({
    ar: ['1', '2', '3'],
    br: ['1', '2'],
  })
  t.matchSnapshot(e)
  t.end()
})

test('decode duplicate properties with bracketedArray=false', function (t) {
  const d = i.decode(data, { bracketedArray: false })
  t.matchSnapshot(d)
  t.end()
})

test('encode duplicate properties with bracketedArray=false', function (t) {
  const e = i.encode({
    ar: ['1', '2', '3'],
    br: ['1', '2'],
  }, { bracketedArray: false })
  t.matchSnapshot(e)
  t.end()
})
