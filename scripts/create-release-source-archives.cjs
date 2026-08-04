const { execFileSync } = require('node:child_process');
const { mkdirSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
const version = packageJson.version;

if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error('package.json must contain a release version in major.minor.patch form.');
}

const tag = `v${version}`;
const outputDirectory = resolve(process.cwd(), process.argv[2] ?? `release/${version}`);
const archivePrefix = `HK64S8x_C_IDE-${version}/`;
const archiveBaseName = `HK64S8x_C_IDE-${version}-source`;

execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}`], { stdio: 'inherit' });
mkdirSync(outputDirectory, { recursive: true });

for (const format of ['zip', 'tar.gz']) {
  const outputPath = resolve(outputDirectory, `${archiveBaseName}.${format === 'zip' ? 'zip' : 'tar.gz'}`);
  execFileSync(
    'git',
    ['archive', `--format=${format}`, `--prefix=${archivePrefix}`, `--output=${outputPath}`, tag],
    { stdio: 'inherit' }
  );
  process.stdout.write(`Created ${outputPath}\n`);
}
