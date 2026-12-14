// Runs zizmorcore/zizmor, the security audit for GitHub Actions workflows, the same way locally and
// in CI.
//
// zizmor is a Rust binary with no npm distribution, so this fetches the pinned release for the
// current platform once, verifies it against the sha256 digest GitHub records for the release
// asset, caches it under node_modules/.cache and executes it with the arguments this script was
// given. Bump VERSION and ASSETS together: each digest is the asset's `digest` field in
// https://api.github.com/repos/zizmorcore/zizmor/releases/tags/v<VERSION>.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const VERSION = '1.33.1'

// Release assets are named after Rust target triples, not Node's process.platform / arch.
const ASSETS: Readonly<Record<string, { readonly name: string; readonly sha256: string }>> = {
  'darwin-arm64': {
    name: 'zizmor-aarch64-apple-darwin.tar.gz',
    sha256: '68516d45723aac36e9c87c47d56e8418009fcb919c6ceb44514d85b9d0c1c011',
  },
  'darwin-x64': {
    name: 'zizmor-x86_64-apple-darwin.tar.gz',
    sha256: '8b609d38243c6dd6ddd29bf93d02d886eb507383fe4735b1cde73e66e4de4f29',
  },
  'linux-arm64': {
    name: 'zizmor-aarch64-unknown-linux-gnu.tar.gz',
    sha256: 'aa487c792a7cbbe86e4f8dccd3b66de33b3b51813c090aaa0842d7ea08a3fc35',
  },
  'linux-x64': {
    name: 'zizmor-x86_64-unknown-linux-gnu.tar.gz',
    sha256: '3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43',
  },
  'win32-x64': {
    name: 'zizmor-x86_64-pc-windows-msvc.zip',
    sha256: 'f02ebeedf651da468b4de19d31f0609050af74e11be41dc46d82e355cf44f68b',
  },
}

const target = `${process.platform}-${process.arch}`
const asset = ASSETS[target]
if (asset === undefined) {
  console.error(`zizmor: no pinned release for ${target}; see scripts/zizmor.ts`)
  process.exit(1)
}

const cacheDir = join(import.meta.dirname, '..', 'node_modules', '.cache', 'zizmor', VERSION)
const binary = join(cacheDir, process.platform === 'win32' ? 'zizmor.exe' : 'zizmor')

if (!existsSync(binary)) {
  const url = `https://github.com/zizmorcore/zizmor/releases/download/v${VERSION}/${asset.name}`
  const response = await fetch(url)
  if (!response.ok) {
    console.error(`zizmor: download failed: ${response.status} ${response.statusText} ${url}`)
    process.exit(1)
  }
  const archive = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(archive).digest('hex')
  if (actual !== asset.sha256) {
    console.error(
      `zizmor: checksum mismatch for ${asset.name}\n  expected ${asset.sha256}\n  actual   ${actual}`,
    )
    process.exit(1)
  }
  rmSync(cacheDir, { recursive: true, force: true })
  mkdirSync(cacheDir, { recursive: true })
  const archivePath = join(cacheDir, asset.name)
  writeFileSync(archivePath, archive)
  // bsdtar (macOS, Windows 10+) and GNU tar both extract .tar.gz; bsdtar also reads .zip.
  execFileSync('tar', ['-xf', archivePath, '-C', cacheDir], { stdio: 'inherit' })
  rmSync(archivePath)
  chmodSync(binary, 0o755)
}

try {
  execFileSync(binary, process.argv.slice(2), { stdio: 'inherit' })
} catch (error) {
  process.exit(
    typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      typeof error.status === 'number'
      ? error.status
      : 1,
  )
}
