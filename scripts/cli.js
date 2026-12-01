#!/usr/bin/env node
/**
 * Shopfloor CLI
 *
 * Usage:
 *   node scripts/cli.js init            — initialise a shopfloor.yaml in CWD
 *                                         and register in ~/.shopfloor/projects.json
 */

'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const COMMANDS = ['init']

function printUsage() {
  console.log('Usage: node scripts/cli.js <command>')
  console.log('\nCommands:')
  console.log('  init    Create shopfloor.yaml in the current directory and register the project')
}

function buildYaml({ name, maxWorktrees = 3, outputMode = 'branch' } = {}) {
  return `version: 1

project:
  name: ${name}
  max_worktrees: ${maxWorktrees}
  output:
    mode: ${outputMode}

pipelines:
  default:
    steps: []

gates:
  after_spec: true
  before_merge: true

environment:
  ports: []
  setup: {}
  teardown: {}

improvement_loop:
  dimensions: []
  triggers:
    manual: true

integrations:
  github:
    repo: null
  linear:
    team_id: null
`
}

function registerProject(projectPath) {
  const registryDir = path.join(os.homedir(), '.shopfloor')
  const registryFile = path.join(registryDir, 'projects.json')

  fs.mkdirSync(registryDir, { recursive: true })

  let projects = []
  if (fs.existsSync(registryFile)) {
    try {
      projects = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
    } catch {
      projects = []
    }
  }

  // Skip if already registered
  const existing = projects.find((p) => p.path === projectPath)
  if (existing) {
    console.log(`Project already registered: ${existing.name} (${projectPath})`)
    return existing
  }

  const now = Date.now()
  const project = {
    id: crypto.randomUUID(),
    name: path.basename(projectPath),
    path: projectPath,
    createdAt: now,
    updatedAt: now
  }

  projects.unshift(project)
  fs.writeFileSync(registryFile, JSON.stringify(projects, null, 2), 'utf8')
  return project
}

function cmdInit() {
  const cwd = process.cwd()
  const yamlPath = path.join(cwd, 'shopfloor.yaml')
  const name = path.basename(cwd)

  if (fs.existsSync(yamlPath)) {
    console.log(`shopfloor.yaml already exists at: ${yamlPath}`)
  } else {
    const yaml = buildYaml({ name })
    fs.writeFileSync(yamlPath, yaml, 'utf8')
    console.log(`Created: ${yamlPath}`)
  }

  const project = registerProject(cwd)
  console.log(`Registered project: ${project.name}`)
  console.log(`Registry: ${path.join(os.homedir(), '.shopfloor', 'projects.json')}`)
}

// ── Entry point ──────────────────────────────────────────────────────────────

const [, , command, ...args] = process.argv

if (!command || !COMMANDS.includes(command)) {
  printUsage()
  process.exit(command ? 1 : 0)
}

if (command === 'init') {
  cmdInit()
}
