#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const ini = require('../lib/ini')
const { formatReport } = require('../lib/compare')

const usage = () => {
  process.stderr.write(`Usage:
 ini-strict validate --schema <schema.js|schema.json> <file.ini> [more.ini ...]
 ini-strict diff [--schema <schema>] <env-name=file.ini> [env-name=file.ini ...]

Exit codes:
 0  all documents valid (and identical, for diff)
 1  validation errors or environment differences were found
 2  bad CLI arguments or unreadable files
`)
}

const loadSchema = (schemaPath) => {
  const resolved = path.resolve(schemaPath)
  delete require.cache[resolved]
  if (resolved.endsWith('.json')) {
    return JSON.parse(fs.readFileSync(resolved, 'utf8'))
  }
  // eslint-disable-next-line import/no-dynamic-require
  return require(resolved)
}

const read = (file) => {
  try {
    return fs.readFileSync(path.resolve(file), 'utf8')
  } catch (error) {
    process.stderr.write(`error: cannot read ${file}: ${error.message}\n`)
    process.exit(2)
  }
}

const runValidate = (args) => {
  let schemaPath = null
  const files = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--schema') {
      schemaPath = args[++i]
    } else {
      files.push(args[i])
    }
  }
  if (!schemaPath || files.length === 0) {
    usage()
    process.exit(2)
  }

  const schema = loadSchema(schemaPath)
  let failed = false
  for (const file of files) {
    const result = ini.validate(read(file), schema, { source: file })
    process.stdout.write(`${file}: ${result.valid ? 'VALID' : 'INVALID'} (${result.issues.length} issue(s))\n`)
    if (!result.valid) {
      failed = true
      process.stdout.write(`${formatReport({ issues: result.issues, environments: [file] })}\n`)
    }
  }
  process.exit(failed ? 1 : 0)
}

const runDiff = (args) => {
  let schemaPath = null
  const documents = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--schema') {
      schemaPath = args[++i]
      continue
    }
    const eq = args[i].indexOf('=')
    if (eq === -1) {
      process.stderr.write(`error: expected NAME=FILE, got "${args[i]}"\n`)
      process.exit(2)
    }
    const name = args[i].slice(0, eq)
    const file = args[i].slice(eq + 1)
    documents[name] = read(file)
  }
  if (Object.keys(documents).length < 2) {
    process.stderr.write('error: diff needs at least two NAME=FILE arguments\n')
    process.exit(2)
  }

  const schema = schemaPath ? loadSchema(schemaPath) : null
  const result = ini.compareEnvironments(documents, schema)
  process.stdout.write(`${formatReport(result)}\n`)
  process.exit(result.valid ? 0 : 1)
}

const command = process.argv[2]
const rest = process.argv.slice(3)

if (command === 'validate') {
  runValidate(rest)
} else if (command === 'diff') {
  runDiff(rest)
} else {
  usage()
  process.exit(2)
}
