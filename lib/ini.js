const { hasOwnProperty } = Object.prototype

const encode = (obj, opt = {}) => {
  if (typeof opt === 'string') {
    opt = { section: opt }
  }
  opt.align = opt.align === true
  opt.newline = opt.newline === true
  opt.sort = opt.sort === true
  opt.whitespace = opt.whitespace === true || opt.align === true
  // The `typeof` check is required because accessing the `process` directly fails on browsers.
  /* istanbul ignore next */
  opt.platform = opt.platform || (typeof process !== 'undefined' && process.platform)
  opt.bracketedArray = opt.bracketedArray !== false

  /* istanbul ignore next */
  const eol = opt.platform === 'win32' ? '\r\n' : '\n'
  const separator = opt.whitespace ? ' = ' : '='
  const children = []

  const keys = opt.sort ? Object.keys(obj).sort() : Object.keys(obj)

  let padToChars = 0
  // If aligning on the separator, then padToChars is determined as follows:
  // 1. Get the keys
  // 2. Exclude keys pointing to objects unless the value is null or an array
  // 3. Add `[]` to array keys
  // 4. Ensure non empty set of keys
  // 5. Reduce the set to the longest `safe` key
  // 6. Get the `safe` length
  if (opt.align) {
    padToChars = safe(
      (
        keys
          .filter(k => obj[k] === null || Array.isArray(obj[k]) || typeof obj[k] !== 'object')
          .map(k => Array.isArray(obj[k]) ? `${k}[]` : k)
      )
        .concat([''])
        .reduce((a, b) => safe(a).length >= safe(b).length ? a : b)
    ).length
  }

  let out = ''
  const arraySuffix = opt.bracketedArray ? '[]' : ''

  for (const k of keys) {
    const val = obj[k]
    if (val && Array.isArray(val)) {
      for (const item of val) {
        out += safe(`${k}${arraySuffix}`).padEnd(padToChars, ' ') + separator + safe(item) + eol
      }
    } else if (val && typeof val === 'object') {
      children.push(k)
    } else {
      out += safe(k).padEnd(padToChars, ' ') + separator + safe(val) + eol
    }
  }

  if (opt.section && out.length) {
    out = '[' + safe(opt.section) + ']' + (opt.newline ? eol + eol : eol) + out
  }

  for (const k of children) {
    const nk = splitSections(k, '.').join('\\.')
    const section = (opt.section ? opt.section + '.' : '') + nk
    const child = encode(obj[k], {
      ...opt,
      section,
    })
    if (out.length && child.length) {
      out += eol
    }

    out += child
  }

  return out
}

function splitSections (str, separator) {
  var lastMatchIndex = 0
  var lastSeparatorIndex = 0
  var nextIndex = 0
  var sections = []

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

const hasOwn = (obj, key) => hasOwnProperty.call(obj, key)

const getSource = opt => {
  for (const key of ['source', 'file', 'filename', 'filePath', 'path', 'name']) {
    if (hasOwn(opt, key) && opt[key] !== undefined && opt[key] !== null) {
      return String(opt[key])
    }
  }
  return null
}

const getCaseSensitivity = opt => {
  if (hasOwn(opt, 'caseSensitiveKeys')) {
    return opt.caseSensitiveKeys !== false
  }
  if (hasOwn(opt, 'caseSensitive')) {
    return opt.caseSensitive !== false
  }
  return opt.caseInsensitive !== true && opt.ignoreCase !== true
}

const getDuplicatePolicy = opt => {
  for (const key of ['duplicateKeys', 'duplicateKeyPolicy', 'duplicates', 'duplicateHandling']) {
    if (hasOwn(opt, key) && opt[key] !== undefined) {
      return opt[key]
    }
  }
  if (hasOwn(opt, 'keepDuplicateKeys')) {
    return opt.keepDuplicateKeys
  }
  if (hasOwn(opt, 'keep')) {
    return opt.keep
  }
  if (hasOwn(opt, 'throwOnDuplicateKeys')) {
    return opt.throwOnDuplicateKeys === false ? 'last' : 'error'
  }
  if (hasOwn(opt, 'allowDuplicateKeys')) {
    return opt.allowDuplicateKeys === false ? 'error' : 'last'
  }
  return undefined
}

const getDuplicateCallback = opt => {
  for (const key of ['onDuplicateKey', 'onDuplicate', 'duplicateKeyHandler']) {
    if (typeof opt[key] === 'function') {
      return opt[key]
    }
  }
  const policy = getDuplicatePolicy(opt)
  return typeof policy === 'function' ? policy : null
}

const splitLines = str => str.split(/\r\n|\r|\n/)

const decodeValue = match => {
  const valueRaw = match[3] ? unsafe(match[4]) : true
  return valueRaw === 'true' ||
    valueRaw === 'false' ||
    valueRaw === 'null' ? JSON.parse(valueRaw)
    : valueRaw
}

const formatLines = lines => {
  if (lines.length === 2) {
    return `lines ${lines[0]} and ${lines[1]}`
  }
  return `lines ${lines.slice(0, -1).join(', ')}, and ${lines[lines.length - 1]}`
}

const formatDuplicate = group => {
  const section = group.section === null || group.section === ''
    ? ''
    : ` in section "[${group.section}]"`
  const source = group.source ? ` in "${group.source}"` : ''
  return `Duplicate key "${group.key}"${section}${source} at ${formatLines(group.lines)}`
}

class DuplicateKeyError extends Error {
  constructor (duplicates) {
    const groups = Array.isArray(duplicates) ? duplicates : [duplicates]
    const message = groups.length === 1
      ? formatDuplicate(groups[0])
      : `Found ${groups.length} duplicate keys:\n${groups.map(group => ` - ${formatDuplicate(group)}`).join('\n')}`
    super(message)
    this.name = 'DuplicateKeyError'
    this.code = 'DUPLICATE_KEY'
    this.errno = 'EDUPLICATEKEY'
    this.duplicates = groups
    this.groups = groups
    this.issues = groups

    const first = groups[0]
    this.key = first.key
    this.section = first.section
    this.path = first.path
    this.source = first.source
    this.file = first.source
    this.filename = first.source
    this.fileName = first.source
    this.sourceFile = first.source
    this.line = first.lines[1] || first.lines[0]
    this.lineNumber = this.line
    this.firstLine = first.lines[0]
    this.firstDuplicateLine = this.line
    this.lines = first.lines
    this.duplicateLines = first.lines.slice(1)
    this.occurrences = first.occurrences
  }

  location () {
    return this.message
  }

  toJSON () {
    return {
      code: this.code,
      message: this.message,
      source: this.source,
      duplicates: this.duplicates,
    }
  }
}

const scanDuplicateKeys = (str, opt = {}) => {
  const bracketedArray = opt.bracketedArray !== false
  const explicitPolicy = getDuplicatePolicy(opt)
  const callback = getDuplicateCallback(opt)
  const detect = bracketedArray || explicitPolicy !== undefined || callback !== null
  if (!detect) {
    return []
  }

  const source = getSource(opt)
  const caseSensitive = getCaseSensitivity(opt)
  const re = /^\[([^\]]*)\]\s*$|^([^=]+)(=(.*))?$/i
  const lines = splitLines(str)
  const states = new Map()
  let section = null
  let sectionIgnored = false

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const lineNo = index + 1
    if (!line || line.match(/^\s*[;#]/) || line.match(/^\s*$/)) {
      continue
    }
    const match = line.match(re)
    if (!match) {
      continue
    }
    if (match[1] !== undefined) {
      section = unsafe(match[1])
      sectionIgnored = section === '__proto__'
      continue
    }
    if (sectionIgnored) {
      continue
    }

    const keyRaw = unsafe(match[2])
    const isArray = bracketedArray &&
      keyRaw.length > 2 &&
      keyRaw.slice(-2) === '[]'
    const key = isArray ? keyRaw.slice(0, -2) : keyRaw
    if (key === '__proto__') {
      continue
    }

    const canonicalKey = caseSensitive ? key : key.toLowerCase()
    const stateKey = (section === null ? 'g' : `s${section}`) + '\0' + canonicalKey
    let state = states.get(stateKey)
    if (!state) {
      state = {
        key,
        section,
        occurrences: [],
      }
      states.set(stateKey, state)
    }

    if (isArray) {
      continue
    }

    state.occurrences.push({
      key,
      rawKey: keyRaw,
      section,
      source,
      line: lineNo,
      value: decodeValue(match),
    })
  }

  const groups = []
  for (const state of states.values()) {
    if (state.occurrences.length < 2) {
      continue
    }
    const occurrences = state.occurrences
    const keys = [...new Set(occurrences.map(occurrence => occurrence.key))]
    groups.push({
      key: occurrences[0].key,
      canonicalKey: caseSensitive
        ? occurrences[0].key
        : occurrences[0].key.toLowerCase(),
      keys,
      section: state.section,
      source,
      file: source,
      path: state.section ? `${state.section}.${occurrences[0].key}` : occurrences[0].key,
      lines: occurrences.map(occurrence => occurrence.line),
      line: occurrences[1].line,
      firstLine: occurrences[0].line,
      duplicateLine: occurrences[1].line,
      occurrences,
    })
  }
  groups.sort((a, b) => a.firstLine - b.firstLine)
  return groups
}

const selectionIndex = (group, choice) => {
  if (choice === 'first' || choice === 'keep-first' || choice === 'earliest') {
    return 0
  }
  if (choice === 'last' || choice === 'keep-last' || choice === 'latest' ||
    choice === 'ignore' || choice === 'warn' || choice === false) {
    return group.occurrences.length - 1
  }
  if (typeof choice === 'number' && Number.isInteger(choice)) {
    const index = choice < 0 ? group.occurrences.length + choice : choice
    if (index >= 0 && index < group.occurrences.length) {
      return index
    }
  }
  if (choice && typeof choice === 'object') {
    if (typeof choice.line === 'number') {
      const index = group.occurrences.findIndex(occurrence => occurrence.line === choice.line)
      if (index !== -1) {
        return index
      }
    }
    if (typeof choice.index === 'number') {
      return selectionIndex(group, choice.index)
    }
    if (choice.keep !== undefined) {
      return selectionIndex(group, choice.keep)
    }
    if (choice.policy !== undefined) {
      return selectionIndex(group, choice.policy)
    }
    if (choice.action !== undefined) {
      return selectionIndex(group, choice.action)
    }
    if (choice.occurrence && typeof choice.occurrence.line === 'number') {
      return group.occurrences.findIndex(occurrence =>
        occurrence.line === choice.occurrence.line &&
        occurrence.key === choice.occurrence.key)
    }
  }
  return null
}

const resolveDuplicateKeys = (str, opt) => {
  const groups = scanDuplicateKeys(str, opt)
  if (groups.length === 0) {
    return {
      groups,
      selected: [],
      skippedLines: new Set(),
    }
  }

  const callback = getDuplicateCallback(opt)
  let policy = getDuplicatePolicy(opt)
  if (policy === undefined) {
    policy = 'error'
  }

  const selected = []
  const skippedLines = new Set()
  for (const group of groups) {
    let choice = policy
    if (callback) {
      choice = callback.length >= 2
        ? callback(group.key, group.lines, group)
        : callback(group)
    }
    if (choice === 'error' || choice === 'throw' || choice === true || choice === undefined) {
      throw new DuplicateKeyError(groups)
    }
    if (choice === 'legacy') {
      selected.push(null)
      continue
    }

    const index = selectionIndex(group, choice)
    if (index === null) {
      throw new TypeError(`invalid duplicate key selection: ${String(choice)}`)
    }
    const occurrence = group.occurrences[index]
    selected.push(occurrence)
    for (const current of group.occurrences) {
      if (current !== occurrence) {
        skippedLines.add(current.line)
      }
    }
  }

  return { groups, selected, skippedLines }
}

const findDuplicateKeys = (str, opt = {}) => scanDuplicateKeys(str, opt)

const checkDuplicateKeys = (str, opt = {}) => {
  const duplicates = scanDuplicateKeys(str, opt)
  return {
    valid: duplicates.length === 0,
    duplicates,
    issues: duplicates,
    source: getSource(opt),
    error: duplicates.length ? new DuplicateKeyError(duplicates) : null,
  }
}

const assertNoDuplicateKeys = (str, opt = {}) => {
  const duplicates = scanDuplicateKeys(str, opt)
  if (duplicates.length) {
    throw new DuplicateKeyError(duplicates)
  }
}

const decode = (str, opt = {}) => {
  opt.bracketedArray = opt.bracketedArray !== false
  const duplicateSelection = resolveDuplicateKeys(str, opt)
  const out = Object.create(null)
  let p = out
  let section = null
  //          section          |key      = value
  const re = /^\[([^\]]*)\]\s*$|^([^=]+)(=(.*))?$/i
  const lines = splitLines(str)
  const duplicates = {}

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const lineNo = index + 1
    if (duplicateSelection.skippedLines.has(lineNo)) {
      continue
    }
    if (!line || line.match(/^\s*[;#]/) || line.match(/^\s*$/)) {
      continue
    }
    const match = line.match(re)
    if (!match) {
      continue
    }
    if (match[1] !== undefined) {
      section = unsafe(match[1])
      if (section === '__proto__') {
        // not allowed
        // keep parsing the section, but don't attach it.
        p = Object.create(null)
        continue
      }
      p = out[section] = out[section] || Object.create(null)
      continue
    }
    const keyRaw = unsafe(match[2])
    let isArray
    if (opt.bracketedArray) {
      isArray = keyRaw.length > 2 && keyRaw.slice(-2) === '[]'
    } else {
      duplicates[keyRaw] = (duplicates?.[keyRaw] || 0) + 1
      isArray = duplicates[keyRaw] > 1
    }
    const key = isArray && keyRaw.endsWith('[]')
      ? keyRaw.slice(0, -2) : keyRaw

    if (key === '__proto__') {
      continue
    }
    const valueRaw = match[3] ? unsafe(match[4]) : true
    const value = valueRaw === 'true' ||
      valueRaw === 'false' ||
      valueRaw === 'null' ? JSON.parse(valueRaw)
      : valueRaw

    // Convert keys with '[]' suffix to an array
    if (isArray) {
      if (!hasOwnProperty.call(p, key)) {
        p[key] = []
      } else if (!Array.isArray(p[key])) {
        p[key] = [p[key]]
      }
    }

    // safeguard against resetting a previously defined
    // array by accidentally forgetting the brackets
    if (Array.isArray(p[key])) {
      p[key].push(value)
    } else {
      p[key] = value
    }
  }

  // {a:{y:1},"a.b":{x:2}} --> {a:{y:1,b:{x:2}}}
  // use a filter to return the keys that have to be deleted.
  const remove = []
  for (const k of Object.keys(out)) {
    if (!hasOwnProperty.call(out, k) ||
      typeof out[k] !== 'object' ||
      Array.isArray(out[k])) {
      continue
    }

    // see if the parent section is also an object.
    // if so, add it to that, and mark this one for deletion
    const parts = splitSections(k, '.')
    p = out
    const l = parts.pop()
    const nl = l.replace(/\\\./g, '.')
    for (const part of parts) {
      if (part === '__proto__') {
        continue
      }
      if (!hasOwnProperty.call(p, part) || typeof p[part] !== 'object') {
        p[part] = Object.create(null)
      }
      p = p[part]
    }
    if (p === out && nl === l) {
      continue
    }

    p[nl] = out[k]
    remove.push(k)
  }
  for (const del of remove) {
    delete out[del]
  }

  return out
}

const isQuoted = val => {
  return (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
}

const safe = val => {
  if (
    typeof val !== 'string' ||
    val.match(/[=\r\n]/) ||
    val.match(/^\[/) ||
    (val.length > 1 && isQuoted(val)) ||
    val !== val.trim()
  ) {
    return JSON.stringify(val)
  }
  return val.split(';').join('\\;').split('#').join('\\#')
}

const unsafe = val => {
  val = (val || '').trim()
  if (isQuoted(val)) {
    // remove the single quotes before calling JSON.parse
    if (val.charAt(0) === "'") {
      val = val.slice(1, -1)
    }
    try {
      val = JSON.parse(val)
    } catch {
      // ignore errors
    }
  } else {
    // walk the val to find the first not-escaped ; character
    let esc = false
    let unesc = ''
    for (let i = 0, l = val.length; i < l; i++) {
      const c = val.charAt(i)
      if (esc) {
        if ('\\;#'.indexOf(c) !== -1) {
          unesc += c
        } else {
          unesc += '\\' + c
        }

        esc = false
      } else if (';#'.indexOf(c) !== -1) {
        break
      } else if (c === '\\') {
        esc = true
      } else {
        unesc += c
      }
    }
    if (esc) {
      unesc += '\\'
    }

    return unesc.trim()
  }
  return val
}

module.exports = {
  parse: decode,
  decode,
  stringify: encode,
  encode,
  safe,
  unsafe,
  DuplicateKeyError,
  duplicateKeys: findDuplicateKeys,
  findDuplicateKeys,
  detectDuplicateKeys: findDuplicateKeys,
  scanDuplicateKeys,
  checkDuplicateKeys,
  assertNoDuplicateKeys,
}
