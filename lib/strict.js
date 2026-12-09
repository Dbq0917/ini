'use strict'

const { parseStrict } = require('./strict-parse')
const { validateSchema } = require('./schema')
const { compareConfigs, formatReport } = require('./compare')
const { ConfigValidationError } = require('./issues')

// Parse + schema-validate one document.
const validate = (text, schema, opt = {}) => {
  const parsed = parseStrict(text, opt)
  const result = validateSchema(parsed, schema, opt)
  return {
    data: result.data,
    parsed,
    issues: result.issues,
    valid: result.valid,
  }
}

const assertValid = (text, schema, opt = {}) => {
  const result = validate(text, schema, opt)
  const errors = result.issues.filter(issue => issue.severity === 'error')
  if (errors.length) {
    throw new ConfigValidationError(errors)
  }
  return result
}

// Parse (and optionally schema-validate) one INI document per environment,
// then diff every key across all environments. Never drops a divergence.
const compareEnvironments = (documents, schema = null, opt = {}) => {
  const envs = Object.create(null)
  for (const [name, text] of Object.entries(documents)) {
    envs[name] = parseStrict(text, { ...opt, source: name })
  }

  const comparison = compareConfigs(envs, opt)

  if (schema) {
    for (const name of Object.keys(envs)) {
      const checked = validateSchema(envs[name], schema, { ...opt, source: name })
      comparison.issues.push(...checked.issues.filter(issue =>
        !comparison.issues.some(existing =>
          existing.code === issue.code &&
          existing.line === issue.line &&
          existing.path === issue.path &&
          existing.message === issue.message)))
    }
    comparison.valid = comparison.issues.every(issue => issue.severity !== 'error') &&
      comparison.differences.length === 0
  }

  return comparison
}

const assertConsistent = (documents, schema = null, opt = {}) => {
  const result = compareEnvironments(documents, schema, opt)
  const blocking = result.issues.filter(issue => issue.severity === 'error')
  if (blocking.length || result.differences.length) {
    const all = [...blocking, ...result.differences.filter(diff => !blocking.includes(diff))]
    throw new ConfigValidationError(all, 'environment consistency check failed')
  }
  return result
}

module.exports = {
  parseStrict,
  validate,
  assertValid,
  validateSchema,
  compareEnvironments,
  assertConsistent,
  compareConfigs,
  formatReport,
}
