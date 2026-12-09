'use strict'

const { CODES, makeIssue } = require('./issues')

const PRIMITIVE_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null'])

const normalizeSchemaNode = (node, path = '') => {
  if (typeof node === 'string') {
    return { type: node }
  }
  if (!node || typeof node !== 'object') {
    throw new Error(`invalid schema definition at ${path || '<root>'}`)
  }
  return node
}

const describeType = (node) => {
  if (node.enum) {
    return `one of ${node.enum.map(value => JSON.stringify(value)).join(', ')}`
  }
  if (node.type === 'array') {
    const item = node.items ? describeType(normalizeSchemaNode(node.items)) : 'any'
    return `array of ${item}`
  }
  return String(node.type || 'any')
}

// Coerce a raw INI token (almost always a string) into the requested type.
// Returns { ok, value, reason }.
const coerce = (raw, quoted, type) => {
  if (type === 'string') {
    if (typeof raw !== 'string') {
      return { ok: false, reason: 'expected a string' }
    }
    return { ok: true, value: raw }
  }

  if (type === 'number' || type === 'integer') {
    if (typeof raw === 'number') {
      if (type === 'integer' && !Number.isInteger(raw)) {
        return { ok: false, reason: 'expected an integer' }
      }
      return { ok: true, value: raw }
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
      return { ok: false, reason: 'expected a number' }
    }
    const num = Number(raw)
    if (!Number.isFinite(num)) {
      return { ok: false, reason: `"${raw}" is not a finite number` }
    }
    if (type === 'integer' && !Number.isInteger(num)) {
      return { ok: false, reason: `"${raw}" is not an integer` }
    }
    return { ok: true, value: num, coerced: !quoted }
  }

  if (type === 'boolean') {
    if (typeof raw === 'boolean') {
      return { ok: true, value: raw }
    }
    if (raw === 'true') {
      return { ok: true, value: true }
    }
    if (raw === 'false') {
      return { ok: true, value: false }
    }
    return { ok: false, reason: `expected true or false, got ${JSON.stringify(raw)}` }
  }

  if (type === 'null') {
    if (raw === null || raw === 'null') {
      return { ok: true, value: null }
    }
    return { ok: false, reason: 'expected null' }
  }

  return { ok: true, value: raw }
}

const checkRange = (node, value) => {
  if (Object.prototype.hasOwnProperty.call(node, 'min') && value < node.min) {
    return `value ${value} is below minimum ${node.min}`
  }
  if (Object.prototype.hasOwnProperty.call(node, 'max') && value > node.max) {
    return `value ${value} is above maximum ${node.max}`
  }
  if (node.minLength !== undefined && typeof value === 'string' && value.length < node.minLength) {
    return `string length ${value.length} is below minLength ${node.minLength}`
  }
  if (node.maxLength !== undefined && typeof value === 'string' && value.length > node.maxLength) {
    return `string length ${value.length} is above maxLength ${node.maxLength}`
  }
  if (node.pattern !== undefined) {
    const re = node.pattern instanceof RegExp ? node.pattern : new RegExp(node.pattern)
    if (typeof value !== 'string' || !re.test(value)) {
      return `value ${JSON.stringify(value)} does not match pattern ${re}`
    }
  }
  return null
}

const validateValue = (node, record, path, source, issues) => {
  const isArrayRecord = Array.isArray(record)
  const { raw, quoted, line } = isArrayRecord
    ? { raw: record, quoted: record.some(item => item.quoted), line: record[0]?.line }
    : record

  if (node.enum) {
    // Enum implies loose coercion of each member's type.
    const match = node.enum.find(candidate => String(candidate) === String(raw))
    if (match === undefined) {
      issues.push(makeIssue({
        code: CODES.ENUM_MISMATCH,
        source,
        line,
        path,
        value: raw,
        expected: node.enum,
        message: `value ${JSON.stringify(raw)} is not allowed; expected ${describeType(node)}`,
      }))
      return undefined
    }
    return match
  }

  if (node.type === 'array') {
    const list = isArrayRecord ? record : [record]
    const itemNode = node.items ? normalizeSchemaNode(node.items, path) : null
    const values = []
    for (const item of list) {
      if (itemNode) {
        const candidate = item && item.text !== undefined ? item.text : item.raw
        const result = coerce(candidate, item.quoted, itemNode.type)
        if (!result.ok) {
          issues.push(makeIssue({
            code: CODES.TYPE_MISMATCH,
            source,
            line: item.line,
            path,
            value: item.raw,
            expected: describeType(node),
            message: result.reason,
          }))
          continue
        }
        const rangeError = checkRange(itemNode, result.value)
        if (rangeError) {
          issues.push(makeIssue({
            code: CODES.OUT_OF_RANGE,
            source,
            line: item.line,
            path,
            value: result.value,
            message: rangeError,
          }))
          continue
        }
        values.push(result.value)
      } else {
        values.push(item.raw)
      }
    }
    if (node.minItems !== undefined && values.length < node.minItems) {
      issues.push(makeIssue({
        code: CODES.OUT_OF_RANGE,
        source,
        line,
        path,
        actual: values.length,
        expected: `at least ${node.minItems} items`,
        message: `array has ${values.length} item(s), expected at least ${node.minItems}`,
      }))
    }
    if (node.maxItems !== undefined && values.length > node.maxItems) {
      issues.push(makeIssue({
        code: CODES.OUT_OF_RANGE,
        source,
        line,
        path,
        actual: values.length,
        expected: `at most ${node.maxItems} items`,
        message: `array has ${values.length} item(s), expected at most ${node.maxItems}`,
      }))
    }
    return values
  }

  if (node.type && PRIMITIVE_TYPES.has(node.type)) {
    const result = coerce(raw, quoted, node.type)
    if (!result.ok) {
      issues.push(makeIssue({
        code: CODES.TYPE_MISMATCH,
        source,
        line,
        path,
        value: raw,
        expected: node.type,
        message: result.reason,
      }))
      return undefined
    }
    const rangeError = checkRange(node, result.value)
    if (rangeError) {
      issues.push(makeIssue({
        code: CODES.OUT_OF_RANGE,
        source,
        line,
        path,
        value: result.value,
        message: rangeError,
      }))
    }
    return result.value
  }

  return raw
}

// Walk the parsed document against a schema.
//
// schema shape:
//   {
//     allowUnknown: false,
//     properties: {
//       port: { type: 'integer', min: 1, max: 65535, required: true },
//       enabled: { type: 'boolean', required: true },
//       database: {
//         type: 'object',
//         properties: { host: { type: 'string', required: true, pattern: '...' } }
//       },
//       hosts: { type: 'array', items: { type: 'string' }, minItems: 1 }
//     }
//   }
//
// A bare string shorthand (`{ port: 'integer' }`) is also accepted.
const validateSchema = (parsed, schema, opt = {}) => {
  const source = opt.source || parsed.source || null
  const allowUnknown = schema.allowUnknown === true
  const issues = [...parsed.issues]
  const result = {}

  const walk = (schemaNode, prefix, target) => {
    const properties = schemaNode.properties || {}
    const prefixDot = prefix ? `${prefix}.` : ''
    const knownPaths = new Set()
    for (const [name, rawNode] of Object.entries(properties)) {
      const node = normalizeSchemaNode(rawNode, prefixDot + name)
      const fullPath = prefixDot + name
      knownPaths.add(fullPath)
      const records = parsed.raw.get(fullPath)
      const subtreeHasValues = parsed.entries.some(entry =>
        entry.path === fullPath || entry.path.startsWith(`${fullPath}.`))

      if (records === undefined) {
        if (node.required && node.type !== 'object' && !subtreeHasValues) {
          issues.push(makeIssue({
            code: CODES.MISSING_KEY,
            source,
            line: null,
            path: fullPath,
            message: `required key "${fullPath}" is missing`,
          }))
        } else if (Object.prototype.hasOwnProperty.call(node, 'default') && node.type !== 'object') {
          target[name] = node.default
        }
      }

      if (node.type === 'object') {
        if (!node.properties) {
          target[name] = parsed.data && getNested(parsed.data, fullPath)
          continue
        }
        target[name] = {}
        walk(node, fullPath, target[name])
        continue
      }

      if (records === undefined) {
        continue
      }

      target[name] = validateValue(node, records, fullPath, source, issues)
    }

    if (!allowUnknown) {
      const reportedUnknown = new Set()
      for (const entry of parsed.entries) {
        // Only report the first occurrence of each unknown path, and only the
        // leaf declaration (nested objects report their own children).
        if (knownPaths.has(entry.path)) {
          continue
        }
        const isNestedKnown = [...knownPaths].some(known =>
          entry.path === known || entry.path.startsWith(`${known}.`))
        if (isNestedKnown) {
          continue
        }
        if (prefix && !entry.path.startsWith(prefixDot)) {
          continue
        }
        if (reportedUnknown.has(entry.path)) {
          continue
        }
        reportedUnknown.add(entry.path)
        issues.push(makeIssue({
          code: CODES.UNKNOWN_KEY,
          source,
          line: entry.line,
          path: entry.path,
          message: `unknown key "${entry.path}" is not declared in the schema`,
        }))
      }
    }
  }

  walk(schema, '', result)

  return {
    data: result,
    issues,
    valid: issues.every(issue => issue.severity !== 'error'),
  }
}

const getNested = (obj, dottedPath) => {
  return dottedPath.split('.').reduce((acc, part) =>
    acc && typeof acc === 'object' ? acc[part] : undefined, obj)
}

module.exports = {
  validateSchema,
  coerce,
  checkRange,
  describeType,
  normalizeSchemaNode,
  getNested,
}
