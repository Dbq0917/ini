'use strict'

const { CODES, makeIssue } = require('./issues')

const stableStringify = (value) => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`
  }
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

const flatten = (obj, prefix = '', acc = Object.create(null)) => {
  if (obj === null || typeof obj !== 'object') {
    acc[prefix] = obj
    return acc
  }
  if (Array.isArray(obj)) {
    acc[prefix] = obj
    return acc
  }
  const keys = Object.keys(obj)
  if (keys.length === 0 && prefix) {
    acc[prefix] = obj
    return acc
  }
  for (const key of keys) {
    const path = prefix ? `${prefix}.${key}` : key
    flatten(obj[key], path, acc)
  }
  return acc
}

// Compare the same configuration across multiple environments.
//
// `envs` is a map of environment name -> parseStrict() result (or raw INI
// text, which is parsed on the fly). Every divergence is reported, including
// keys present in only some environments and per-env parse/validation issues.
const compareConfigs = (envs, opt = {}) => {
  const allPaths = new Set()
  const parsed = Object.create(null)
  const perEnvIssues = Object.create(null)
  const flatByEnv = Object.create(null)
  const lineByEnv = Object.create(null)

  for (const [name, document] of Object.entries(envs)) {
    const doc = typeof document === 'string'
      ? require('./strict-parse').parseStrict(document, { source: name })
      : document
    parsed[name] = doc
    perEnvIssues[name] = doc.issues || []
    const flat = flatten(doc.data)
    flatByEnv[name] = flat
    lineByEnv[name] = new Map((doc.entries || []).map(entry => [entry.path, entry.line]))
    for (const path of Object.keys(flat)) {
      allPaths.add(path)
    }
  }

  const envNames = Object.keys(parsed)
  const differences = []

  for (const path of [...allPaths].sort()) {
    const canonical = new Map()
    const presentIn = []

    for (const name of envNames) {
      const flat = flatByEnv[name]
      if (Object.prototype.hasOwnProperty.call(flat, path)) {
        presentIn.push(name)
        canonical.set(name, stableStringify(flat[path]))
      }
    }

    const distinct = new Set(canonical.values())
    const missingIn = envNames.filter(name => !presentIn.includes(name))

    if (distinct.size > 1 || missingIn.length > 0) {
      const values = {}
      const lines = {}
      for (const name of envNames) {
        const flat = flatByEnv[name]
        if (Object.prototype.hasOwnProperty.call(flat, path)) {
          values[name] = flat[path]
          lines[name] = lineByEnv[name].get(path) ??
            ((parsed[name].lines && parsed[name].lines.get(path)) || null)
        } else {
          values[name] = undefined
          lines[name] = null
        }
      }

      const detail = envNames.map((name) => {
        if (!(name in values) || values[name] === undefined) {
          return `${name}: <missing>`
        }
        const at = lines[name] ? ` (line ${lines[name]})` : ''
        return `${name}${at}: ${stableStringify(values[name])}`
      }).join(' | ')

      differences.push(makeIssue({
        code: CODES.ENV_MISMATCH,
        path,
        envs: envNames,
        value: values,
        line: lines,
        expected: distinct.size === 1 ? values[presentIn[0]] : undefined,
        message: `value of "${path}" differs across environments -> ${detail}`,
      }))
    }
  }

  // Roll up every parse/validation issue per environment so nothing is lost.
  const issues = []
  for (const name of envNames) {
    for (const issue of perEnvIssues[name]) {
      issues.push(issue)
    }
  }
  if (opt.includeWarnings === false) {
    for (const diff of differences) {
      issues.push(diff)
    }
  } else {
    issues.push(...differences)
  }

  return {
    differences,
    issues,
    valid: issues.every(issue => issue.severity !== 'error') && differences.length === 0,
    environments: envNames,
    data: Object.fromEntries(envNames.map(name => [name, parsed[name].data])),
  }
}

const formatReport = (result) => {
  const lines = []
  for (const issue of result.issues) {
    lines.push(`[${issue.severity || 'error'}] ${issue.code} ${issue.location()}`)
  }
  if (lines.length === 0) {
    return `OK: ${result.environments.join(', ')} are identical and valid`
  }
  return lines.join('\n')
}

module.exports = {
  compareConfigs,
  flatten,
  stableStringify,
  formatReport,
}
