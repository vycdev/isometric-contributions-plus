import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { pnpmCommand } from './pnpm.js'

test('browser packaging regenerates output when Parcel misses file deletions', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser build order '))
  try {
    for (const name of ['src', 'scripts', 'package.json', '.parcelrc']) {
      fs.cpSync(path.join(root, name), path.join(dir, name), {
        recursive: true
      })
    }
    fs.symlinkSync(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
      'junction'
    )
    const resources = path.join(
      dir,
      'safari/Isometric Contributions/Isometric Contributions Extension/Resources'
    )
    fs.mkdirSync(resources, { recursive: true })
    execFileSync(...pnpmCommand(['run', 'build']), { cwd: dir })

    // Keep a real Parcel cache and simulate a watcher that misses the output
    // deletions when the packaging scripts clear dist.
    fs.writeFileSync(
      path.join(dir, 'parcel-watcher.cjs'),
      `const { createRequire } = require('node:module')
const parcelRequire = createRequire(require.resolve('parcel'))
const coreRequire = createRequire(parcelRequire.resolve('@parcel/core'))
coreRequire('@parcel/fs').NodeFS.prototype.getEventsSince = async () => []
`
    )
    const options = {
      cwd: dir,
      env: {
        ...process.env,
        NODE_OPTIONS: [
          process.env.NODE_OPTIONS,
          '--require=./parcel-watcher.cjs'
        ]
          .filter(Boolean)
          .join(' ')
      }
    }
    execFileSync(...pnpmCommand(['run', 'build:all']), options)
    for (const browser of ['chrome', 'edge', 'firefox']) {
      const artifact = `artifacts/isometric-contributions-plus-${browser}.zip`
      assert.ok(fs.statSync(path.join(dir, artifact)).size > 0, artifact)
    }
    const manifestFile = path.join(dir, 'dist/manifest.json')
    assert.equal(JSON.parse(fs.readFileSync(manifestFile)).manifest_version, 2)
    // Bundles ship without source maps but keep the dependency's notice.
    const scripts = fs
      .readdirSync(path.join(dir, 'dist'))
      .filter((file) => file.endsWith('.js'))
    for (const file of scripts) {
      const content = fs.readFileSync(path.join(dir, 'dist', file), 'utf8')
      assert.doesNotMatch(content, /sourceMappingURL/, file)
    }
    const obelisk = scripts.find((file) => file.startsWith('obelisk.min.'))
    assert.match(
      fs.readFileSync(path.join(dir, 'dist', obelisk), 'utf8'),
      /^\/\*!\r?\n \* obelisk\.js[\s\S]*?MIT licensed/
    )

    execFileSync(
      ...pnpmCommand(['run', 'build:safari', '--resources-only']),
      options
    )
    const manifest = JSON.parse(fs.readFileSync(manifestFile))
    assert.equal(manifest.manifest_version, 3)
    assert.ok(manifest.action.default_popup)
    const popup = fs.readFileSync(path.join(resources, 'popup.html'), 'utf8')
    assert.match(popup, /popup\.js/)
    assert.match(popup, /popup\.css/)
    for (const file of ['popup.js', 'popup.css']) {
      assert.ok(fs.statSync(path.join(resources, file)).size > 0)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
