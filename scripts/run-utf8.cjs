const { spawnSync } = require('node:child_process');

function createUtf8Environment(env = process.env) {
  return {
    ...env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    npm_config_unicode: 'true'
  };
}

function createSpawnRequest(args, platform = process.platform) {
  if (args.length === 0) {
    return {
      command: process.execPath,
      args: ['-e', 'process.exit(1)']
    };
  }

  if (platform === 'win32') {
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', buildWindowsCommand(args)]
    };
  }

  return {
    command: args[0],
    args: args.slice(1)
  };
}

function buildWindowsCommand(args) {
  return `chcp 65001 >NUL && ${args.map(quoteWindowsArgument).join(' ')}`;
}

function quoteWindowsArgument(value) {
  if (/^[A-Za-z0-9_./:\\-]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function run(args = process.argv.slice(2)) {
  if (args.length === 0) {
    console.error('Usage: node scripts/run-utf8.cjs <command> [...args]');
    return 1;
  }

  const request = createSpawnRequest(args);
  const result = spawnSync(request.command, request.args, {
    stdio: 'inherit',
    env: createUtf8Environment(),
    windowsHide: false
  });

  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  if (typeof result.status === 'number') return result.status;
  if (result.signal) {
    console.error(`Command terminated by signal ${result.signal}.`);
    return 1;
  }
  return 0;
}

if (require.main === module) {
  process.exitCode = run();
}

module.exports = {
  buildWindowsCommand,
  createSpawnRequest,
  createUtf8Environment,
  quoteWindowsArgument,
  run
};
