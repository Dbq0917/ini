'use strict'

const { CODES, SEVERITIES, makeIssue } = require('./issues')

// Same shape as the historical section splitter: dots split sections unless
// escaped with a backslash. Kept local so the strict parser does not depend on
// internals of the lenient decoder.
const splitSections = (str, separator) => {
  let lastMatchIndex = 0
  let lastSeparatorIndex = 0
  let nextIndex = 0
  const sections = []

  do {
    nextIndex = str.indexOf(separator, lastMatchIndex)

    if (nextIndex !== -1) {
      lastMatchIndex = nextIndex + separator.length

      if (nextIndex > 0 && str[nextIndex - 1] === '\\') {
        continue
      }

      sections.push(str.slice(lastSeparatorIndex, nextIndex))
      lastSeparatorIndex = nextIndex + separator.length
    }
  } while (nextIndex !== -1)

  sections.push(str.slice(lastSeparatorIndex))

  return sections
}

const isQuoted = (val) => {
  return (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
}

// Unquote / unescape a raw token, mirroring the historical `unsafe` behaviour
// while additionally reporting whether the token was quoted and whether its
// quoted payload was parseable.
const decodeToken = (input) => {
  const trimmed = (input || '').trim()

  if (isQuoted(trimmed)) {
    let token = trimmed
    if (token.charAt(0) === "'") {
      token = token.slice(1, -1)
      return { value: token, raw: trimmed, quoted: true, valid: true }
    }
    try {
      return { value: JSON.parse(token), raw: trimmed, quoted: true, valid: true }
    } catch {
      return { value: trimmed, raw: trimmed, quoted: true, valid: false }
    }
  }

  let esc = false
  let unesc = ''
  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed.charAt(i)
    if (esc) {
      if ('\\;#'.indexOf(char) !== -1) {
        unesc += char
      } else {
        unesc += '\\' + char
      }
      esc = false
    } else if (';#'.indexOf(char) !== -1) {
      break
    } else if (char === '\\') {
      esc = true
    } else {
      unesc += char
    }
  }
  if (esc) {
    unesc += '\\'
  }

  const opensQuote = trimmed.startsWith('"') || trimmed.startsWith("'")
  const valid = !opensQuote
  return { value: unesc.trim(), raw: trimmed, quoted: opensQuote, valid }
}

const joinPath = (section, key) => section ? `${section}.${key}` : key

// Mirror the historical value coercion: unquoted true/false/null become the
// corresponding JS values. The raw string is still retained in `raw`/`entries`
// so the schema layer sees exactly what was written.
const coerceLegacy = (token) => {
  if (!token.quoted && token.valid &&
    (token.value === 'true' || token.value === 'false' || token.value === 'null')) {
    return JSON.parse(token.value)
  }
  return token.value
}

// Strict, line-aware INI parser.
//
// Every tolerance the legacy parser applies silently is preserved (so existing
// production files keep decoding to the exact same data shape), but each one is
// recorded as an issue carrying the 1-based line number instead of being
// swallowed. Values are kept as their raw strings; type coercion is the schema
// layer's job.
const parseStrict = (text, opt = {}) => {
  const bracketedArray = opt.bracketedArray !== false
  const bareKeys = opt.bareKeys || 'warn' // 'allow' | 'warn' | 'error'
  const source = opt.source || null

  const issues = []
  const out = Object.create(null)
  const entries = []
  const linesByPath = new Map()
  const rawByPath = new Map()
  const sectionLines = new Map()
  const duplicateCounters = Object.create(null)

  let section = null
  let container = out

  const pushIssue = (props) => {
    issues.push(makeIssue({ source, ...props }))
  }

  const lines = String(text).split(/\r\n|\r|\n/)

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const lineNo = index + 1

    if (!line || /^\s*[;#]/.test(line) || /^\s*$/.test(line)) {
      continue
    }

    const sectionMatch = line.match(/^\s*\[([^\]]*)\]\s*$/)
    if (sectionMatch) {
      const nextSection = decodeToken(sectionMatch[1]).value
      if (nextSection === '__proto__') {
        pushIssue({
          code: CODES.FORBIDDEN_KEY,
          message: 'section "__proto__" is not allowed and was ignored',
          line: lineNo,
          path: nextSection,
        })
        container = Object.create(null)
        continue
      }
      if (sectionLines.has(nextSection)) {
        pushIssue({
          code: CODES.DUPLICATE_SECTION,
          message: `section "[${nextSection}]" is redeclared (first seen on line ${sectionLines.get(nextSection)})`,
          severity: SEVERITIES.warning,
          line: lineNo,
          path: nextSection,
        })
      } else {
        sectionLines.set(nextSection, lineNo)
      }
      section = nextSection
      container = out[section] = out[section] || Object.create(null)
      continue
    }

    if (/^\s*\[/.test(line)) {
      pushIssue({
        code: CODES.MALFORMED_LINE,
        message: 'malformed section header, expected "[name]"',
        line: lineNo,
        value: line.trim(),
      })
    }

    const eqIndex = line.indexOf('=')
    const keyPart = eqIndex === -1 ? line : line.slice(0, eqIndex)
    const hasEquals = eqIndex !== -1
    const valuePart = hasEquals ? line.slice(eqIndex + 1) : ''

    const keyToken = decodeToken(keyPart)
    const keyRaw = keyToken.value

    if (!keyRaw) {
      pushIssue({
        code: CODES.MALFORMED_LINE,
        message: 'line has no key',
        line: lineNo,
        value: line.trim(),
      })
      continue
    }

    let isArray = false
    if (bracketedArray) {
      isArray = keyRaw.length > 2 && keyRaw.slice(-2) === '[]'
    } else {
      duplicateCounters[keyRaw] = (duplicateCounters[keyRaw] || 0) + 1
      isArray = duplicateCounters[keyRaw] > 1
    }
    const key = isArray && keyRaw.endsWith('[]') ? keyRaw.slice(0, -2) : keyRaw

    if (key === '__proto__') {
      pushIssue({
        code: CODES.FORBIDDEN_KEY,
        message: 'key "__proto__" is not allowed and was ignored',
        line: lineNo,
        path: joinPath(section, key),
      })
      continue
    }

    if (!hasEquals) {
      const severity = bareKeys === 'error'
        ? SEVERITIES.error
        : bareKeys === 'allow'
          ? null
          : SEVERITIES.warning
      if (severity) {
        pushIssue({
          code: CODES.BARE_KEY,
          message: `key "${key}" has no "= value"; legacy parsers treat it as boolean true`,
          severity,
          line: lineNo,
          path: joinPath(section, key),
        })
      }
    }

    const valueToken = hasEquals
      ? decodeToken(valuePart)
      : { value: true, raw: '', quoted: false, valid: true, bare: true }
    const rawText = valueToken.bare ? null : valueToken.value
    if (valueToken.quoted && !valueToken.valid) {
      pushIssue({
        code: CODES.INVALID_VALUE,
        message: `quoted value for "${key}" is not valid quoted text`,
        line: lineNo,
        path: joinPath(section, key),
        value: valueToken.raw,
      })
    }

    const path = joinPath(section, key)
    const alreadyDefined = rawByPath.has(path)

    if (alreadyDefined && !(isArray && bracketedArray)) {
      pushIssue({
        code: CODES.DUPLICATE_KEY,
        message: bracketedArray
          ? `key "${key}" is set more than once without the "[]" array suffix`
          : `key "${key}" is set more than once; repeated keys are silently turned into an array`,
        severity: SEVERITIES.warning,
        line: lineNo,
        path,
        value: valueToken.raw,
        actual: linesByPath.get(path),
      })
    }

    if (isArray) {
      if (!alreadyDefined) {
        rawByPath.set(path, [])
        linesByPath.set(path, lineNo)
      }
      if (!Array.isArray(rawByPath.get(path))) {
        rawByPath.set(path, [rawByPath.get(path)])
      }
      rawByPath.get(path).push({
        text: rawText,
        raw: valueToken.bare ? null : coerceLegacy(valueToken),
        quoted: valueToken.quoted,
        line: lineNo,
      })
      if (!Object.prototype.hasOwnProperty.call(container, key)) {
        container[key] = []
      } else if (!Array.isArray(container[key])) {
        // Safeguard against resetting a previously defined scalar by
        // "forgetting" the brackets, exactly like the legacy decoder.
        container[key] = [container[key]]
      }
      container[key].push(valueToken.bare ? true : coerceLegacy(valueToken))
    } else {
      if (Array.isArray(container[key])) {
        // A plain key following bracketed entries joins the existing array.
        rawByPath.get(path).push({
          text: rawText,
          raw: valueToken.bare ? null : coerceLegacy(valueToken),
          quoted: valueToken.quoted,
          line: lineNo,
        })
        container[key].push(valueToken.bare ? true : coerceLegacy(valueToken))
      } else {
        const record = {
          text: rawText,
          raw: valueToken.bare ? null : coerceLegacy(valueToken),
          quoted: valueToken.quoted,
          line: lineNo,
        }
        if (bracketedArray) {
          // Duplicate plain key: last value wins, matching the legacy decoder.
          rawByPath.set(path, record)
          linesByPath.set(path, lineNo)
          container[key] = valueToken.bare ? true : coerceLegacy(valueToken)
        } else {
          // Without brackets the second occurrence of a plain key is already
          // classified as an array above, so the first (scalar) occurrence is
          // the only record that reaches this branch.
          rawByPath.set(path, record)
          linesByPath.set(path, lineNo)
          container[key] = valueToken.bare ? true : coerceLegacy(valueToken)
        }
      }
    }

    entries.push({
      path,
      key,
      section,
      line: lineNo,
      raw: valueToken.bare ? null : valueToken.value,
      quoted: valueToken.quoted,
      array: isArray,
    })
  }

  // Replicate the legacy dotted-section nesting so `data` is byte-for-byte the
  // same shape the historical decoder would have produced.
  const remove = []
  for (const key of Object.keys(out)) {
    if (typeof out[key] !== 'object' || Array.isArray(out[key])) {
      continue
    }

    const parts = splitSections(key, '.')
    let target = out
    const leaf = parts.pop()
    const nestedLeaf = leaf.replace(/\\\./g, '.')
    for (const part of parts) {
      if (part === '__proto__') {
        continue
      }
      if (!Object.prototype.hasOwnProperty.call(target, part) || typeof target[part] !== 'object') {
        target[part] = Object.create(null)
      }
      target = target[part]
    }
    if (target === out && nestedLeaf === leaf) {
      continue
    }

    target[nestedLeaf] = out[key]
    remove.push(key)
  }
  for (const key of remove) {
    delete out[key]
  }

  return {
    data: out,
    entries,
    issues,
    lines: linesByPath,
    raw: rawByPath,
    sections: sectionLines,
  }
}

module.exports = {
  parseStrict,
  decodeToken,
  splitSections,
}
