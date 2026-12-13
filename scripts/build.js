#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { pnpmCommand } from './pnpm.js'
import { ARTIFACT_NAMES, transformForFirefox } from './publishing-config.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const distDir = path.join(rootDir, 'dist')
const artifactsDir = path.join(rootDir, 'artifacts')

const browsers = Object.fromEntries(
  Object.entries(ARTIFACT_NAMES).map(([browser, zipName]) => [
    browser,
    { zipName }
  ])
)

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

function cleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true })
  }

  fs.mkdirSync(dir, { recursive: true })
}

function writeDistManifest(manifest) {
  const distManifestPath = path.join(distDir, 'manifest.json')
  fs.writeFileSync(distManifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}

function runParcelBuild() {
  console.log('Running Parcel build...')
  execFileSync(
    ...pnpmCommand([
      'exec',
      'parcel',
      'build',
      'src/manifest.json',
      // Packaging clears dist before the build. Parcel must write every bundle.
      '--no-cache',
      // Inline source maps would ship to users and be parsed on every page.
      '--no-source-maps'
    ]),
    {
      cwd: rootDir,
      stdio: 'inherit'
    }
  )
  restoreDependencyNotices()
}

// Minification drops the vendored library's MIT notice, which must ship with
// every copy. (The Safari build restores it the same way.)
function restoreDependencyNotices() {
  const source = fs.readFileSync(
    path.join(rootDir, 'src', 'obelisk.min.js'),
    'utf8'
  )
  const notice = source.match(/^\/\*![\s\S]*?\*\//)?.[0]
  if (!notice) throw new Error('obelisk.min.js has lost its license notice')
  for (const file of fs.readdirSync(distDir)) {
    if (!/^obelisk\.min\..*\.js$/.test(file)) continue
    const target = path.join(distDir, file)
    const content = fs.readFileSync(target, 'utf8')
    if (!content.startsWith('/*!')) {
      fs.writeFileSync(target, `${notice}\n${content}`)
    }
  }
}

function createZip(browser) {
  const config = browsers[browser]
  const zipPath = path.join(artifactsDir, config.zipName)

  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath)
  }

  console.log(`Creating ${config.zipName}...`)
  execFileSync(
    ...pnpmCommand([
      'exec',
      'web-ext',
      'build',
      '--source-dir',
      distDir,
      '--artifacts-dir',
      artifactsDir,
      '--filename',
      config.zipName
    ]),
    { cwd: rootDir, stdio: 'inherit' }
  )

  const stats = fs.statSync(zipPath)
  console.log(
    `Created ${config.zipName} (${(stats.size / 1024).toFixed(1)} KB)`
  )
}

function build(browser) {
  // Validate the launcher before deleting an existing build.
  pnpmCommand([])
  console.log(`\n=== Building for ${browser} ===\n`)

  cleanDir(distDir)
  ensureDir(artifactsDir)

  // Build with Parcel (uses v3 manifest)
  runParcelBuild()

  // For Firefox, transform the manifest in dist/
  if (browser === 'firefox') {
    console.log('Transforming manifest for Firefox (v3 → v2)...')
    const manifest = JSON.parse(
      fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8')
    )
    const v2Manifest = transformForFirefox(manifest)
    writeDistManifest(v2Manifest)
  }

  createZip(browser)

  console.log(`\n✓ ${browser} build complete\n`)
}

function buildAll() {
  for (const browser of Object.keys(browsers)) {
    build(browser)
  }

  console.log('=== All builds complete ===\n')
  console.log('Artifacts:')
  for (const browser of Object.keys(browsers)) {
    const config = browsers[browser]
    const zipPath = path.join(artifactsDir, config.zipName)
    if (fs.existsSync(zipPath)) {
      const stats = fs.statSync(zipPath)
      console.log(`  ${config.zipName} (${(stats.size / 1024).toFixed(1)} KB)`)
    }
  }
}

const target = process.argv[2]

if (!target) {
  console.error('Usage: pnpm run build:<chrome|edge|firefox|all>')
  process.exit(1)
}

if (target === 'all') {
  buildAll()
} else if (browsers[target]) {
  build(target)
} else {
  console.error(`Unknown target: ${target}`)
  console.error('Usage: pnpm run build:<chrome|edge|firefox|all>')
  process.exit(1)
}
