const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const SERVICE_NAME = 'com.pilz.google-home-buttplug';
const HOME_DIR = process.env.HOME || (typeof os.homedir === 'function' ? os.homedir() : '/Users/pilz');
const LAUNCH_AGENTS_DIR = path.join(HOME_DIR, 'Library', 'LaunchAgents');
const PLIST_PATH = path.join(LAUNCH_AGENTS_DIR, `${SERVICE_NAME}.plist`);
const PROJECT_DIR = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(PROJECT_DIR, 'logs');
const STDOUT_LOG = path.join(LOGS_DIR, 'bridge.log');
const STDERR_LOG = path.join(LOGS_DIR, 'bridge.error.log');

const nodePath = process.execPath;
const scriptPath = path.join(PROJECT_DIR, 'src', 'index.js');

/**
 * Resolves configuration and dependencies allowing dependency injection for testing.
 */
function resolveConfig(options = {}) {
  const fsObj = options.fs || fs;
  const execFn = options.exec || execSync;
  const logger = options.logger || console;

  const serviceName = options.serviceName || (options.paths && options.paths.serviceName) || SERVICE_NAME;
  const homeDir = options.homeDir || (options.paths && options.paths.homeDir) || HOME_DIR;
  const launchAgentsDir = options.launchAgentsDir || (options.paths && options.paths.launchAgentsDir) || path.join(homeDir, 'Library', 'LaunchAgents');
  const plistPath = options.plistPath || (options.paths && options.paths.plistPath) || path.join(launchAgentsDir, `${serviceName}.plist`);
  const projectDir = options.projectDir || (options.paths && options.paths.projectDir) || PROJECT_DIR;
  const logsDir = options.logsDir || (options.paths && options.paths.logsDir) || path.join(projectDir, 'logs');
  const stdoutLog = options.stdoutLog || (options.paths && options.paths.stdoutLog) || path.join(logsDir, 'bridge.log');
  const stderrLog = options.stderrLog || (options.paths && options.paths.stderrLog) || path.join(logsDir, 'bridge.error.log');
  const resolvedNodePath = options.nodePath || (options.paths && options.paths.nodePath) || nodePath;
  const resolvedScriptPath = options.scriptPath || (options.paths && options.paths.scriptPath) || scriptPath;

  return {
    fs: fsObj,
    exec: execFn,
    logger,
    serviceName,
    homeDir,
    launchAgentsDir,
    plistPath,
    projectDir,
    logsDir,
    stdoutLog,
    stderrLog,
    nodePath: resolvedNodePath,
    scriptPath: resolvedScriptPath
  };
}

/**
 * Generates the launchd XML plist content for the service.
 */
function generatePlist(options = {}) {
  const cfg = resolveConfig(options);
  const nodeDir = path.dirname(cfg.nodePath);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${cfg.serviceName}</string>
    <key>ProgramArguments</key>
    <array>
        <string>${cfg.nodePath}</string>
        <string>${cfg.scriptPath}</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${cfg.projectDir}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${cfg.stdoutLog}</string>
    <key>StandardErrorPath</key>
    <string>${cfg.stderrLog}</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${nodeDir}</string>
    </dict>
</dict>
</plist>
`;
}

/**
 * Installs and loads the LaunchAgent service.
 */
function install(options = {}) {
  const cfg = resolveConfig(options);
  cfg.logger.log(`[Service] Installing LaunchAgent: ${cfg.serviceName}...`);

  if (!cfg.fs.existsSync(cfg.launchAgentsDir)) {
    cfg.fs.mkdirSync(cfg.launchAgentsDir, { recursive: true });
  }
  if (!cfg.fs.existsSync(cfg.logsDir)) {
    cfg.fs.mkdirSync(cfg.logsDir, { recursive: true });
  }

  // Attempt to unload any existing service before writing new configuration
  try {
    cfg.exec(`launchctl unload "${cfg.plistPath}" 2>/dev/null`);
  } catch (_) {}

  cfg.fs.writeFileSync(cfg.plistPath, generatePlist(options), 'utf8');
  cfg.logger.log(`[Service] Wrote plist to: ${cfg.plistPath}`);

  cfg.exec(`launchctl load "${cfg.plistPath}"`);
  cfg.logger.log('[Service] Service loaded and started successfully!');
  cfg.logger.log(`[Service] Logs are streaming to: ${cfg.stdoutLog}`);

  return {
    success: true,
    plistPath: cfg.plistPath,
    logPath: cfg.stdoutLog
  };
}

/**
 * Unloads and removes the LaunchAgent service.
 */
function uninstall(options = {}) {
  const cfg = resolveConfig(options);
  cfg.logger.log(`[Service] Uninstalling LaunchAgent: ${cfg.serviceName}...`);

  try {
    cfg.exec(`launchctl unload "${cfg.plistPath}" 2>/dev/null`);
    cfg.logger.log('[Service] Service unloaded.');
  } catch (_) {
    cfg.logger.log('[Service] Service was not running.');
  }

  if (cfg.fs.existsSync(cfg.plistPath)) {
    cfg.fs.unlinkSync(cfg.plistPath);
    cfg.logger.log(`[Service] Removed: ${cfg.plistPath}`);
  }
  cfg.logger.log('[Service] Uninstallation complete.');

  return { success: true };
}

/**
 * Checks the running status of the LaunchAgent service.
 */
function status(options = {}) {
  const cfg = resolveConfig(options);
  cfg.logger.log(`[Service] Checking status for ${cfg.serviceName}...`);

  try {
    const rawOutput = cfg.exec(`launchctl list | grep "${cfg.serviceName}" || true`, { encoding: 'utf8' }) || '';
    const trimmed = rawOutput.toString().trim();

    if (trimmed) {
      const parts = trimmed.split(/\s+/);
      const rawPid = parts[0];
      const pid = rawPid === '-' ? null : (Number.isNaN(Number(rawPid)) ? rawPid : Number(rawPid));
      const lastExit = parts[1] !== undefined ? (Number.isNaN(Number(parts[1])) ? parts[1] : Number(parts[1])) : null;
      const pidDisplay = rawPid === '-' ? 'Not running' : rawPid;

      cfg.logger.log(`[Service] Status: ACTIVE | PID: ${pidDisplay} | Last Exit Code: ${lastExit !== null ? lastExit : 'unknown'}`);
      return { active: true, pid, lastExit };
    } else {
      cfg.logger.log('[Service] Status: INACTIVE (not installed or not loaded)');
      return { active: false, pid: null, lastExit: null };
    }
  } catch (err) {
    cfg.logger.error('[Service] Error checking status:', err.message);
    return { active: false, pid: null, lastExit: null, error: err.message };
  }
}

/**
 * Reads or tails the service stdout log file.
 */
function logs(options = {}, lines = 20) {
  const cfg = resolveConfig(options);

  if (cfg.fs.existsSync(cfg.stdoutLog)) {
    cfg.logger.log(`--- Last ${lines} lines of ${cfg.stdoutLog} ---`);
    let content = '';
    try {
      if (typeof cfg.exec === 'function') {
        const out = cfg.exec(`tail -n ${lines} "${cfg.stdoutLog}"`, { encoding: 'utf8' });
        content = typeof out === 'string' ? out : (out ? out.toString() : '');
      } else {
        const fileContent = cfg.fs.readFileSync(cfg.stdoutLog, 'utf8');
        content = fileContent.split('\n').slice(-lines).join('\n');
      }
    } catch (_) {
      try {
        const fileContent = cfg.fs.readFileSync(cfg.stdoutLog, 'utf8');
        content = fileContent.split('\n').slice(-lines).join('\n');
      } catch (e) {
        content = '';
      }
    }
    cfg.logger.log(content);

    let errContent = '';
    if (cfg.fs.existsSync(cfg.stderrLog)) {
      try {
        const fullErr = cfg.fs.readFileSync(cfg.stderrLog, 'utf8').trim();
        if (fullErr) {
          errContent = fullErr.split('\n').slice(-lines).join('\n');
          cfg.logger.log(`\n--- Last ${lines} lines of errors (${cfg.stderrLog}) ---`);
          cfg.logger.log(errContent);
        }
      } catch (_) {}
    }

    return { exists: true, content, errorContent: errContent || null };
  } else {
    cfg.logger.log(`No log file found at ${cfg.stdoutLog} yet.`);
    return { exists: false };
  }
}

/**
 * Dispatches command from CLI or arguments.
 */
function runCli(command, options = {}) {
  const cfg = resolveConfig(options);
  const cmd = command || 'help';

  switch (cmd) {
    case 'install':
      return install(options);
    case 'uninstall':
      return uninstall(options);
    case 'status':
      return status(options);
    case 'logs': {
      const lineCount = options.lines || 20;
      return logs(options, lineCount);
    }
    default:
      cfg.logger.log('Usage: node scripts/service.js [install|uninstall|status|logs]');
      return { usage: true, message: 'Usage: node scripts/service.js [install|uninstall|status|logs]' };
  }
}

if (require.main === module) {
  const lineArg = process.argv[3] ? parseInt(process.argv[3], 10) : undefined;
  runCli(process.argv[2], {
    lines: Number.isFinite(lineArg) && lineArg > 0 ? lineArg : undefined
  });
}

module.exports = {
  SERVICE_NAME,
  HOME_DIR,
  LAUNCH_AGENTS_DIR,
  PLIST_PATH,
  PROJECT_DIR,
  LOGS_DIR,
  STDOUT_LOG,
  STDERR_LOG,
  nodePath,
  scriptPath,
  generatePlist,
  install,
  uninstall,
  status,
  logs,
  runCli
};
