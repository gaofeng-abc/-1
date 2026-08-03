const { existsSync, rmSync } = require('node:fs')
const { spawnSync } = require('node:child_process')

const ROOT_REQUIRED_PATHS = [
  'node_modules/@xyflow/react/package.json',
  'node_modules/@vitejs/plugin-react/package.json',
  'node_modules/electron-vite/package.json'
]

const KUN_REQUIRED_PATHS = [
  'kun/package-lock.json',
  'kun/node_modules/diff/package.json',
  'kun/node_modules/zod/package.json',
  'kun/node_modules/@modelcontextprotocol/sdk/package.json'
]
const KUN_SQLITE_MODULE_PATH = 'kun/node_modules/better-sqlite3'

function run(command, args) {
  return spawnSync(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      npm_config_audit: 'false',
      npm_config_fund: 'false'
    }
  })
}

function ensureKunInstall() {
  if (!ROOT_REQUIRED_PATHS.every((path) => existsSync(path))) {
    // The IDE calls Kun's build from a clean checkout where this package's
    // dependencies have not yet been installed. Avoid postinstall recursion.
    const installRoot = run('npm', ['ci', '--ignore-scripts'])
    if (installRoot.status !== 0) {
      process.exit(installRoot.status || 1)
    }
  }

  if (!KUN_REQUIRED_PATHS.every((path) => existsSync(path))) {
    const installKun = run('npm', ['--prefix', 'kun', 'ci', '--ignore-scripts'])
    if (installKun.status !== 0) {
      process.exit(installKun.status || 1)
    }
  }

  if (existsSync(KUN_SQLITE_MODULE_PATH)) {
    rmSync(KUN_SQLITE_MODULE_PATH, { recursive: true, force: true })
    return
  }
}

ensureKunInstall()
