#!/usr/bin/env node

/**
 * Stage a slim Kun runtime for the IDE installer.
 *
 * Architecture (IDE-hosted):
 * - Kun UI = already-built renderer/preload assets loaded in an IDE BrowserWindow
 * - Kun HTTP agent = Node child (kun/dist/cli/serve-entry.js)
 * - NO nested Electron, NO Claude platform binary (~220MB), NO GUI-only npm tree
 *
 * Target: keep the NSIS Setup under ~100MB when combined with Electron compression.
 */

const { spawnSync } = require('node:child_process');
const {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} = require('node:fs');
const { basename, dirname, join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const kunRoot = join(root, 'Kun-0.2.23');
const buildRoot = join(root, 'build');
const stageRoot = join(buildRoot, 'kun-runtime-stage-v10');
const stagedKunRoot = join(stageRoot, 'Kun-0.2.23');
const stageMarkerPath = join(stageRoot, '.kun-runtime-stage.json');
const archivePath = join(buildRoot, 'Kun-0.2.23-runtime.zip');
const archiveTempPath = `${archivePath}.tmp`;
const archiveMarkerPath = join(buildRoot, '.kun-runtime-archive.json');
const stageVersion = 12;

// Only packages that ide-host.js + its shared main chunk still externalize.
// Renderer UI deps are already bundled into out/renderer — do not reinstall them.
const ideHostRootDependencies = [
  'html-to-docx',
  'openclaw',
  'proxy-agent',
  'react',
  'react-dom',
  'react-markdown',
  'remark-gfm',
  'zod'
];

// Minimal Kun HTTP serve dependencies (computer-use / jimp stay out of the installer).
// SQLite is an optional index and falls back to JSONL when its native module is absent.
const kunServeDependencies = [
  '@anthropic-ai/claude-agent-sdk',
  '@modelcontextprotocol/sdk',
  'diff',
  'proxy-agent',
  'zod'
];

const trackedInputPaths = [
  'package.json',
  'package-lock.json',
  'electron.vite.config.ts',
  'postcss.config.js',
  'tailwind.config.js',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
  'src',
  'resources',
  'vendor',
  join('kun', 'package.json'),
  join('kun', 'package-lock.json'),
  join('kun', 'tsconfig.json'),
  join('kun', 'tsconfig.build.json'),
  join('kun', 'src'),
  join('kun', 'scripts')
].map((entry) => join(kunRoot, entry));

function main() {
  assertPath(kunRoot, 'Kun source root');

  if (isStageCurrent()) {
    console.log(`Kun runtime stage is current, reusing: ${stagedKunRoot}`);
  } else {
    buildStage();
  }

  buildArchiveIfNeeded();
}

function buildStage() {
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--prefix', kunRoot, 'run', 'build']);
  assertTailwindRendererStyles();

  rmSync(stageRoot, { recursive: true, force: true });
  mkdirSync(stagedKunRoot, { recursive: true });

  copyRequiredEntry('out');
  // vendor/openclaw-shim is installed after the slim npm install (openclaw pointed at it).
  mkdirSync(join(stagedKunRoot, 'vendor'), { recursive: true });
  cpSync(join(kunRoot, 'vendor', 'openclaw-shim'), join(stagedKunRoot, 'vendor', 'openclaw-shim'), {
    recursive: true,
    force: true,
    verbatimSymlinks: true
  });
  copyRequiredEntry('package.json');
  copyRequiredEntry(join('kun', 'dist'));
  copyRequiredEntry(join('kun', 'package.json'));
  // Whisper / nested Electron / full GUI dep tree are intentionally omitted.

  slimStagedRootPackageJson();
  slimStagedKunPackageJson();
  installProductionDependencies();
  pruneIdeHostMainBundle();

  assertPath(join(stagedKunRoot, 'out/main/ide-host.js'), 'IDE-hosted Kun bootstrap');
  assertPath(join(stagedKunRoot, 'out/renderer/index.html'), 'Kun renderer');
  assertPath(join(stagedKunRoot, 'kun/dist/cli/serve-entry.js'), 'Kun HTTP serve entry');

  writeFileSync(
    stageMarkerPath,
    JSON.stringify({ stageVersion, generatedAt: new Date().toISOString(), root: stagedKunRoot }, null, 2)
  );
  console.log(`Kun runtime stage written: ${stagedKunRoot}`);
}

function assertTailwindRendererStyles() {
  const rendererHtmlPath = join(kunRoot, 'out', 'renderer', 'index.html');
  const rendererHtml = readFileSync(rendererHtmlPath, 'utf8');
  const cssHrefMatch = /<link\b[^>]*\bhref=["']([^"']*\/assets\/index-[^"']+\.css)["'][^>]*>/i.exec(
    rendererHtml
  );
  if (!cssHrefMatch) {
    throw new Error(`Kun renderer stylesheet link was not found: ${rendererHtmlPath}`);
  }

  const cssPath = join(dirname(rendererHtmlPath), cssHrefMatch[1]);
  const stylesheet = readFileSync(cssPath, 'utf8');
  if (
    stylesheet.includes('@tailwind') ||
    !stylesheet.includes('.text-\\[13px\\]') ||
    !stylesheet.includes('.rounded-\\[6px\\]')
  ) {
    throw new Error(
      `Kun renderer Tailwind CSS was not expanded correctly: ${cssPath}. ` +
        'Check postcss.config.js and tailwind.config.js before packaging.'
    );
  }
}

function slimStagedRootPackageJson() {
  const packageJsonPath = join(stagedKunRoot, 'package.json');
  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  const nextDeps = {};
  for (const name of ideHostRootDependencies) {
    if (name === 'openclaw') {
      nextDeps.openclaw = 'file:vendor/openclaw-shim';
      continue;
    }
    if (pkg.dependencies?.[name]) nextDeps[name] = pkg.dependencies[name];
  }
  pkg.dependencies = nextDeps;
  delete pkg.devDependencies;
  delete pkg.scripts;
  writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`);
  rmSync(join(stagedKunRoot, 'package-lock.json'), { force: true });
  console.log(
    `slimmed staged package.json to ${Object.keys(nextDeps).length} IDE-host runtime dependencies`
  );
}

function slimStagedKunPackageJson() {
  const packageJsonPath = join(stagedKunRoot, 'kun', 'package.json');
  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  const nextDeps = {};
  for (const name of kunServeDependencies) {
    if (pkg.dependencies?.[name]) nextDeps[name] = pkg.dependencies[name];
  }
  pkg.dependencies = nextDeps;
  delete pkg.devDependencies;
  delete pkg.scripts;
  writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`);
  rmSync(join(stagedKunRoot, 'kun', 'package-lock.json'), { force: true });
  console.log(
    `slimmed staged kun/package.json to ${Object.keys(nextDeps).length} serve dependencies`
  );
}

function buildArchiveIfNeeded() {
  const stageMtime = statSync(stageMarkerPath).mtimeMs;
  if (
    existsSync(archivePath) &&
    existsSync(archiveMarkerPath) &&
    statSync(archiveMarkerPath).mtimeMs >= stageMtime
  ) {
    console.log(`Kun runtime archive is current, reusing: ${archivePath}`);
    return;
  }

  rmSync(archiveTempPath, { force: true });
  const sevenZip = join(root, 'node_modules', '7zip-bin', 'win', process.arch, '7za.exe');
  assertPath(sevenZip, '7-Zip executable');
  run(sevenZip, ['a', '-tzip', '-mx=0', '-bso0', '-bsp0', archiveTempPath, 'Kun-0.2.23'], stageRoot);
  rmSync(archivePath, { force: true });
  renameSync(archiveTempPath, archivePath);
  writeFileSync(
    archiveMarkerPath,
    JSON.stringify({ generatedAt: new Date().toISOString(), archive: archivePath }, null, 2)
  );
  console.log(`Kun runtime archive written: ${archivePath}`);
}

function isStageCurrent() {
  if (!existsSync(stageMarkerPath)) return false;
  if (!existsSync(stagedKunRoot)) return false;
  if (!existsSync(join(stagedKunRoot, 'package.json'))) return false;
  if (!existsSync(join(stagedKunRoot, 'out/main/ide-host.js'))) return false;
  if (!existsSync(join(stagedKunRoot, 'out/renderer/index.html'))) return false;
  if (!existsSync(join(stagedKunRoot, 'kun/dist/cli/serve-entry.js'))) return false;

  try {
    const marker = JSON.parse(readFileSync(stageMarkerPath, 'utf8'));
    if (marker.stageVersion !== stageVersion) return false;
  } catch {
    return false;
  }

  const stageMtime = statSync(stageMarkerPath).mtimeMs;
  for (const inputPath of trackedInputPaths) {
    assertPath(inputPath, inputPath);
    if (getNewestMtimeMs(inputPath) > stageMtime) return false;
  }
  return true;
}

function installProductionDependencies() {
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  // Skip optional Claude binaries and native install hooks. Kun's SQLite index
  // is intentionally omitted so the runtime uses its JSONL fallback instead.
  run(
    npmCommand,
    ['install', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund'],
    join(stagedKunRoot, 'kun')
  );

  // Root IDE-host deps have no native postinstall requirements.
  run(
    npmCommand,
    ['install', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund'],
    stagedKunRoot
  );

  const openclawTarget = join(stagedKunRoot, 'node_modules', 'openclaw');
  rmSync(openclawTarget, { recursive: true, force: true });
  cpSync(join(stagedKunRoot, 'vendor', 'openclaw-shim'), openclawTarget, {
    recursive: true,
    force: true,
    verbatimSymlinks: true
  });

  rmSync(join(stagedKunRoot, 'node_modules', 'electron'), { recursive: true, force: true });

  pruneClaudeAgentSdkBinaries(join(stagedKunRoot, 'kun', 'node_modules'));
  pruneClaudeAgentSdkBinaries(join(stagedKunRoot, 'node_modules'));

  const pruned = pruneDevelopmentArtifacts(stagedKunRoot);
  prunePackagedRuntimeArtifacts(stagedKunRoot);
  console.log(`pruned ${pruned} development artifact files`);
  console.log('installed production dependencies without nested Electron runtime');
}

function pruneClaudeAgentSdkBinaries(nodeModulesRoot) {
  if (!existsSync(nodeModulesRoot)) return;

  const anthropicDir = join(nodeModulesRoot, '@anthropic-ai');
  if (!existsSync(anthropicDir)) return;

  let removed = 0;
  for (const entry of readdirSync(anthropicDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith('claude-agent-sdk-')) continue;
    rmSync(join(anthropicDir, entry.name), { recursive: true, force: true });
    removed += 1;
  }
  if (removed > 0) {
    console.log(`pruned ${removed} Claude Agent SDK platform binary packages under ${anthropicDir}`);
  }
}

function pruneIdeHostMainBundle() {
  const mainDir = join(stagedKunRoot, 'out', 'main');
  if (!existsSync(mainDir)) return;

  // Standalone Kun GUI entrypoints are unused under IDE host.
  for (const name of ['index.js', 'claw-schedule-mcp-node-entry.js']) {
    rmSync(join(mainDir, name), { force: true });
  }

  const chunksDir = join(mainDir, 'chunks');
  if (!existsSync(chunksDir)) return;

  const keepPrefixes = ['runtime-sse-ipc-'];
  for (const entry of readdirSync(chunksDir)) {
    if (keepPrefixes.some((prefix) => entry.startsWith(prefix))) continue;
    rmSync(join(chunksDir, entry), { force: true, recursive: true });
  }
  console.log('pruned unused Kun main entrypoints/chunks for IDE host');
}

function pruneDevelopmentArtifacts(path) {
  let removedCount = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const childPath = join(path, entry.name);
    if (entry.isDirectory()) {
      removedCount += pruneDevelopmentArtifacts(childPath);
      continue;
    }
    if (!entry.isFile()) continue;

    const lowerName = entry.name.toLowerCase();
    if (
      lowerName.endsWith('.map') ||
      lowerName.endsWith('.d.ts') ||
      lowerName.endsWith('.d.mts') ||
      lowerName.endsWith('.d.cts') ||
      lowerName.endsWith('.pdb') ||
      lowerName.endsWith('.ts') ||
      lowerName.endsWith('.tsx') ||
      lowerName.endsWith('.cts')
    ) {
      rmSync(childPath, { force: true });
      removedCount += 1;
    }
  }
  return removedCount;
}

function prunePackagedRuntimeArtifacts(runtimeRoot) {
  const removeDirs = [
    join(runtimeRoot, 'resources'),
    join(runtimeRoot, 'scripts'),
    join(runtimeRoot, 'node_modules', '@napi-rs'),
    join(runtimeRoot, 'node_modules', 'better-sqlite3', 'deps'),
    join(runtimeRoot, 'kun', 'node_modules', 'better-sqlite3', 'deps'),
    join(runtimeRoot, 'node_modules', 'typescript'),
    join(runtimeRoot, 'kun', 'node_modules', 'typescript'),
    join(runtimeRoot, 'node_modules', 'jimp'),
    join(runtimeRoot, 'kun', 'node_modules', 'jimp'),
    join(runtimeRoot, 'node_modules', '@jimp'),
    join(runtimeRoot, 'kun', 'node_modules', '@jimp'),
    join(runtimeRoot, 'node_modules', '@computer-use'),
    join(runtimeRoot, 'kun', 'node_modules', '@computer-use'),
    join(runtimeRoot, 'node_modules', 'pdfjs-dist'),
    join(runtimeRoot, 'node_modules', 'mermaid'),
    join(runtimeRoot, 'node_modules', 'electron-updater'),
    join(runtimeRoot, 'node_modules', 'electron-store'),
    join(runtimeRoot, 'node_modules', 'node-pty'),
    join(runtimeRoot, 'node_modules', '@larksuiteoapi'),
    join(runtimeRoot, 'node_modules', '@tencent-weixin'),
    join(runtimeRoot, 'node_modules', 'shiki'),
    join(runtimeRoot, 'node_modules', '@shikijs')
  ];

  let removedDirs = 0;
  for (const dir of removeDirs) {
    if (!existsSync(dir)) continue;
    rmSync(dir, { recursive: true, force: true });
    removedDirs += 1;
  }

  const disposableDirNames = new Set([
    'test',
    'tests',
    '__tests__',
    'docs',
    'doc',
    'example',
    'examples',
    'coverage',
    'benchmark',
    'benchmarks',
    'demo',
    'demos'
  ]);
  const removedDisposableDirs = pruneDisposablePackageDirs(runtimeRoot, disposableDirNames);
  console.log(
    `pruned packaged runtime dirs: ${removedDirs} fat dirs, ${removedDisposableDirs} disposable dirs`
  );
}

function pruneDisposablePackageDirs(path, disposableDirNames) {
  let removedCount = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const childPath = join(path, entry.name);
    if (!entry.isDirectory()) continue;
    if (disposableDirNames.has(entry.name.toLowerCase())) {
      rmSync(childPath, { recursive: true, force: true });
      removedCount += 1;
      continue;
    }
    removedCount += pruneDisposablePackageDirs(childPath, disposableDirNames);
  }
  return removedCount;
}

function getNewestMtimeMs(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;

  let newest = stat.mtimeMs;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const childPath = join(path, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, getNewestMtimeMs(childPath));
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      newest = Math.max(newest, statSync(childPath).mtimeMs);
    }
  }
  return newest;
}

function copyRequiredEntry(relativePath) {
  const from = join(kunRoot, relativePath);
  const to = join(stagedKunRoot, relativePath);
  assertPath(from, relativePath);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, {
    recursive: true,
    force: true,
    verbatimSymlinks: true
  });
  console.log(`copied ${relativePath}`);
}

function assertPath(path, label) {
  if (!existsSync(path)) {
    throw new Error(`Missing ${label}: ${path}`);
  }
}

function run(command, args, cwd = root) {
  const request = createSpawnRequest(command, args);
  const result = spawnSync(request.command, request.args, {
    cwd,
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.status !== 0) {
    const display = [basename(command), ...args].join(' ');
    throw new Error(
      `${display} failed with exit code ${result.status ?? 'unknown'}${result.error ? `: ${result.error.message}` : ''}`
    );
  }
}

function createSpawnRequest(command, args) {
  if (process.platform === 'win32' && command.endsWith('.cmd')) {
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', buildWindowsCommandLine([command, ...args])]
    };
  }
  return { command, args };
}

function buildWindowsCommandLine(args) {
  return args.map(quoteWindowsArg).join(' ');
}

function quoteWindowsArg(value) {
  const text = String(value);
  if (!/[\s"&|<>^]/.test(text)) return text;
  return `"${text.replace(/(["^&|<>])/g, '^$1')}"`;
}

main();
