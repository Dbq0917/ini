'use strict'

// Issue codes surfaced by the strict parser, schema validator and comparer.
// Keeping them in one place makes them easy to grep and to branch on in
// calling code.
const CODES = Object.freeze({
  MALFORMED_LINE: 'MALFORMED_LINE',
  FORBIDDEN_KEY: 'FORBIDDEN_KEY',
  BARE_KEY: 'BARE_KEY',
  DUPLICATE_KEY: 'DUPLICATE_KEY',
  DUPLICATE_SECTION: 'DUPLICATE_SECTION',
  INVALID_VALUE: 'INVALID_VALUE',
  TYPE_MISMATCH: 'TYPE_MISMATCH',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  ENUM_MISMATCH: 'ENUM_MISMATCH',
  UNKNOWN_KEY: 'UNKNOWN_KEY',
  MISSING_KEY: 'MISSING_KEY',
  SCHEMA_MISMATCH: 'SCHEMA_MISMATCH',
  ENV_MISMATCH: 'ENV_MISMATCH',
})

const SEVERITIES = Object.freeze({
  error: 'error',
  warning: 'warning',
})

class ConfigIssue extends Error {
  constructor ({
    code,
    message,
    severity = SEVERITIES.error,
    source = null,
    line = null,
    path = null,
    value = undefined,
    expected = undefined,
    actual = undefined,
    envs = null,
  }) {
    super(message)
    this.name = 'ConfigIssue'
    this.code = code
    this.severity = severity
    this.source = source
    this.line = line
    this.path = path
    if (value !== undefined) {
      this.value = value
    }
    if (expected !== undefined) {
      this.expected = expected
    }
    if (actual !== undefined) {
      this.actual = actual
    }
    if (envs !== null) {
      this.envs = envs
    }
  }

  // Stable, machine- and human-readable identifier of *where* the problem is.
  location () {
    const where = []
    if (this.source) {
      where.push(this.source)
    }
    if (this.line !== null && typeof this.line !== 'object') {
      where.push(`line ${this.line}`)
    }
    const prefix = where.length ? `${where.join(' ')}: ` : ''
    const at = this.path ? `${this.path}: ` : ''
    return `${prefix}${at}${this.message}`
  }

  toJSON () {
    const json = {
      code: this.code,
      severity: this.severity,
      message: this.message,
    }
    if (this.source) {
      json.source = this.source
    }
    if (this.line !== null) {
      json.line = this.line
    }
    if (this.path) {
      json.path = this.path
    }
    if (this.envs) {
      json.envs = this.envs
    }
    for (const key of ['value', 'expected', 'actual']) {
      if (this[key] !== undefined) {
        json[key] = this[key]
      }
    }
    return json
  }
}

class ConfigValidationError extends Error {
  constructor (issues, message = 'configuration validation failed') {
    const list = Array.isArray(issues) ? issues : [issues]
    const summary = list.map(issue => ` - ${issue.location()}`).join('\n')
    super(`${message} with ${list.length} issue${list.length === 1 ? '' : 's'}:\n${summary}`)
    this.name = 'ConfigValidationError'
    this.issues = list
  }
}

const makeIssue = (issue) => new ConfigIssue(issue)

module.exports = {
  CODES,
  SEVERITIES,
  ConfigIssue,
  ConfigValidationError,
  makeIssue,
}
