const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Require the service manager module (will fail in RED phase if not implemented)
const {
  generatePlist,
  install,
  uninstall,
  status,
  logs,
  runCli,
  SERVICE_NAME,
  HOME_DIR,
  LAUNCH_AGENTS_DIR,
  PLIST_PATH,
  PROJECT_DIR,
  LOGS_DIR,
  STDOUT_LOG,
  STDERR_LOG,
  nodePath,
  scriptPath
} = require('../scripts/service.js');

describe('LaunchAgent Service Manager (scripts/service.js)', () => {
  let loggedMessages = [];
  let loggedErrors = [];

  const createMockLogger = () => ({
    log: (...args) => loggedMessages.push(args.join(' ')),
    error: (...args) => loggedErrors.push(args.join(' ')),
    warn: (...args) => loggedMessages.push(args.join(' '))
  });

  beforeEach(() => {
    loggedMessages = [];
    loggedErrors = [];
  });

  describe('Constants and Defaults', () => {
    it('should export expected default constants', () => {
      assert.equal(SERVICE_NAME, 'com.pilz.google-home-buttplug');
      assert.ok(HOME_DIR);
      assert.equal(LAUNCH_AGENTS_DIR, path.join(HOME_DIR, 'Library', 'LaunchAgents'));
      assert.equal(PLIST_PATH, path.join(LAUNCH_AGENTS_DIR, 'com.pilz.google-home-buttplug.plist'));
      assert.equal(PROJECT_DIR, path.resolve(__dirname, '..'));
      assert.equal(LOGS_DIR, path.join(PROJECT_DIR, 'logs'));
      assert.equal(STDOUT_LOG, path.join(LOGS_DIR, 'bridge.log'));
      assert.equal(STDERR_LOG, path.join(LOGS_DIR, 'bridge.error.log'));
      assert.equal(nodePath, process.execPath);
      assert.equal(scriptPath, path.join(PROJECT_DIR, 'src', 'index.js'));
    });
  });

  describe('generatePlist', () => {
    it('should generate valid XML plist string with default parameters', () => {
      const xml = generatePlist();

      assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
      assert.match(xml, /<!DOCTYPE plist PUBLIC "-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN"/);
      assert.match(xml, /<key>Label<\/key>\s*<string>com\.pilz\.google-home-buttplug<\/string>/);
      assert.match(xml, /<key>ProgramArguments<\/key>\s*<array>\s*<string>.*<\/string>\s*<string>.*index\.js<\/string>\s*<\/array>/);
      assert.match(xml, /<key>WorkingDirectory<\/key>\s*<string>.*google-home-buttplug<\/string>/);
      assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
      assert.match(xml, /<key>KeepAlive<\/key>\s*<true\/>/);
      assert.match(xml, /<key>StandardOutPath<\/key>\s*<string>.*bridge\.log<\/string>/);
      assert.match(xml, /<key>StandardErrorPath<\/key>\s*<string>.*bridge\.error\.log<\/string>/);
      assert.match(xml, /<key>EnvironmentVariables<\/key>\s*<dict>\s*<key>PATH<\/key>\s*<string>.*<\/string>\s*<\/dict>/);
    });

    it('should respect custom options for paths and serviceName', () => {
      const customOptions = {
        serviceName: 'com.test.custom-service',
        nodePath: '/usr/local/bin/custom-node',
        scriptPath: '/app/custom/index.js',
        projectDir: '/app/custom',
        stdoutLog: '/app/custom/logs/out.log',
        stderrLog: '/app/custom/logs/err.log'
      };

      const xml = generatePlist(customOptions);

      assert.match(xml, /<key>Label<\/key>\s*<string>com\.test\.custom-service<\/string>/);
      assert.match(xml, /<string>\/usr\/local\/bin\/custom-node<\/string>/);
      assert.match(xml, /<string>\/app\/custom\/index\.js<\/string>/);
      assert.match(xml, /<key>WorkingDirectory<\/key>\s*<string>\/app\/custom<\/string>/);
      assert.match(xml, /<key>StandardOutPath<\/key>\s*<string>\/app\/custom\/logs\/out\.log<\/string>/);
      assert.match(xml, /<key>StandardErrorPath<\/key>\s*<string>\/app\/custom\/logs\/err\.log<\/string>/);
      assert.match(xml, /<string>\/usr\/local\/bin:\/usr\/bin:\/bin:\/usr\/sbin:\/sbin:\/usr\/local\/bin<\/string>/);
    });
  });

  describe('install', () => {
    it('should create directories, unload existing, write plist file, and load service', () => {
      const createdDirs = [];
      const writtenFiles = {};
      const executedCommands = [];
      const logger = createMockLogger();

      const mockFs = {
        existsSync: (dir) => false,
        mkdirSync: (dir, opts) => {
          createdDirs.push({ dir, opts });
        },
        writeFileSync: (filePath, data, enc) => {
          writtenFiles[filePath] = { data, enc };
        }
      };

      const mockExec = (cmd) => {
        executedCommands.push(cmd);
        return '';
      };

      const testPaths = {
        launchAgentsDir: '/fake/LaunchAgents',
        logsDir: '/fake/logs',
        plistPath: '/fake/LaunchAgents/com.pilz.google-home-buttplug.plist',
        stdoutLog: '/fake/logs/bridge.log',
        stderrLog: '/fake/logs/bridge.error.log',
        serviceName: 'com.pilz.google-home-buttplug'
      };

      const result = install({
        fs: mockFs,
        exec: mockExec,
        logger,
        ...testPaths
      });

      assert.equal(result.success, true);
      assert.equal(result.plistPath, testPaths.plistPath);
      assert.equal(result.logPath, testPaths.stdoutLog);

      // Verify directories created
      assert.equal(createdDirs.length, 2);
      assert.deepEqual(createdDirs[0], { dir: '/fake/LaunchAgents', opts: { recursive: true } });
      assert.deepEqual(createdDirs[1], { dir: '/fake/logs', opts: { recursive: true } });

      // Verify unload before write
      assert.equal(executedCommands.length, 2);
      assert.equal(executedCommands[0], 'launchctl unload "/fake/LaunchAgents/com.pilz.google-home-buttplug.plist" 2>/dev/null');
      assert.equal(executedCommands[1], 'launchctl load "/fake/LaunchAgents/com.pilz.google-home-buttplug.plist"');

      // Verify file written
      assert.ok(writtenFiles['/fake/LaunchAgents/com.pilz.google-home-buttplug.plist']);
      assert.match(writtenFiles['/fake/LaunchAgents/com.pilz.google-home-buttplug.plist'].data, /com\.pilz\.google-home-buttplug/);
      assert.equal(writtenFiles['/fake/LaunchAgents/com.pilz.google-home-buttplug.plist'].enc, 'utf8');

      // Verify logs
      const output = loggedMessages.join('\n');
      assert.match(output, /Installing LaunchAgent: com\.pilz\.google-home-buttplug/);
      assert.match(output, /Wrote plist to: \/fake\/LaunchAgents\/com\.pilz\.google-home-buttplug\.plist/);
      assert.match(output, /Service loaded and started successfully!/);
      assert.match(output, /Logs are streaming to: \/fake\/logs\/bridge\.log/);
    });

    it('should ignore unload errors when service was not previously loaded', () => {
      const mockFs = {
        existsSync: () => true,
        mkdirSync: () => {},
        writeFileSync: () => {}
      };

      let unloadAttempted = false;
      let loadAttempted = false;

      const mockExec = (cmd) => {
        if (cmd.includes('unload')) {
          unloadAttempted = true;
          throw new Error('Could not find specified service');
        }
        if (cmd.includes('load')) {
          loadAttempted = true;
          return '';
        }
      };

      const result = install({
        fs: mockFs,
        exec: mockExec,
        logger: createMockLogger(),
        plistPath: '/mock/service.plist'
      });

      assert.equal(result.success, true);
      assert.equal(unloadAttempted, true);
      assert.equal(loadAttempted, true);
    });
  });

  describe('uninstall', () => {
    it('should unload service, remove plist file, and report success', () => {
      const executedCommands = [];
      const unlinkedFiles = [];
      const logger = createMockLogger();

      const mockFs = {
        existsSync: (p) => p === '/fake/test.plist',
        unlinkSync: (p) => unlinkedFiles.push(p)
      };

      const mockExec = (cmd) => {
        executedCommands.push(cmd);
        return '';
      };

      const result = uninstall({
        fs: mockFs,
        exec: mockExec,
        logger,
        plistPath: '/fake/test.plist',
        serviceName: 'com.test.service'
      });

      assert.equal(result.success, true);
      assert.equal(executedCommands.length, 1);
      assert.equal(executedCommands[0], 'launchctl unload "/fake/test.plist" 2>/dev/null');
      assert.deepEqual(unlinkedFiles, ['/fake/test.plist']);

      const output = loggedMessages.join('\n');
      assert.match(output, /Uninstalling LaunchAgent: com\.test\.service/);
      assert.match(output, /Service unloaded\./);
      assert.match(output, /Removed: \/fake\/test\.plist/);
      assert.match(output, /Uninstallation complete\./);
    });

    it('should handle service not running and missing plist gracefully', () => {
      const executedCommands = [];
      const unlinkedFiles = [];
      const logger = createMockLogger();

      const mockFs = {
        existsSync: () => false,
        unlinkSync: (p) => unlinkedFiles.push(p)
      };

      const mockExec = (cmd) => {
        executedCommands.push(cmd);
        throw new Error('Service not loaded');
      };

      const result = uninstall({
        fs: mockFs,
        exec: mockExec,
        logger,
        plistPath: '/fake/missing.plist',
        serviceName: 'com.test.service'
      });

      assert.equal(result.success, true);
      assert.equal(executedCommands.length, 1);
      assert.equal(unlinkedFiles.length, 0); // Not unlinked because file did not exist

      const output = loggedMessages.join('\n');
      assert.match(output, /Service was not running\./);
      assert.match(output, /Uninstallation complete\./);
    });
  });

  describe('status', () => {
    it('should parse active running process with numeric PID and exit code 0', () => {
      const logger = createMockLogger();
      const mockExec = (cmd) => {
        assert.match(cmd, /launchctl list \| grep "com\.pilz\.google-home-buttplug" \|\| true/);
        return '45812\t0\tcom.pilz.google-home-buttplug\n';
      };

      const res = status({
        exec: mockExec,
        logger,
        serviceName: 'com.pilz.google-home-buttplug'
      });

      assert.deepEqual(res, {
        active: true,
        pid: 45812,
        lastExit: 0
      });

      const output = loggedMessages.join('\n');
      assert.match(output, /Status: ACTIVE \| PID: 45812 \| Last Exit Code: 0/);
    });

    it('should parse stopped process with "-" PID and exit code 0', () => {
      const logger = createMockLogger();
      const mockExec = () => '-\t0\tcom.pilz.google-home-buttplug\n';

      const res = status({
        exec: mockExec,
        logger,
        serviceName: 'com.pilz.google-home-buttplug'
      });

      assert.deepEqual(res, {
        active: true,
        pid: null,
        lastExit: 0
      });

      const output = loggedMessages.join('\n');
      assert.match(output, /Status: ACTIVE \| PID: Not running \| Last Exit Code: 0/);
    });

    it('should return inactive when service is not loaded/found', () => {
      const logger = createMockLogger();
      const mockExec = () => '   \n';

      const res = status({
        exec: mockExec,
        logger,
        serviceName: 'com.pilz.google-home-buttplug'
      });

      assert.deepEqual(res, {
        active: false,
        pid: null,
        lastExit: null
      });

      const output = loggedMessages.join('\n');
      assert.match(output, /Status: INACTIVE \(not installed or not loaded\)/);
    });

    it('should handle exec error gracefully and log error', () => {
      const logger = createMockLogger();
      const mockExec = () => {
        throw new Error('launchctl binary missing');
      };

      const res = status({
        exec: mockExec,
        logger,
        serviceName: 'com.pilz.google-home-buttplug'
      });

      assert.equal(res.active, false);
      assert.equal(res.pid, null);
      assert.equal(res.lastExit, null);
      assert.equal(res.error, 'launchctl binary missing');

      const errOutput = loggedErrors.join('\n');
      assert.match(errOutput, /Error checking status: launchctl binary missing/);
    });
  });

  describe('logs', () => {
    it('should read and log tail content when stdout log file exists', () => {
      const logger = createMockLogger();
      const mockFs = {
        existsSync: (p) => p === '/fake/logs/bridge.log'
      };

      const mockExec = (cmd) => {
        assert.equal(cmd, 'tail -n 20 "/fake/logs/bridge.log"');
        return 'Line 1\nLine 2\nLine 3\n';
      };

      const res = logs({
        fs: mockFs,
        exec: mockExec,
        logger,
        stdoutLog: '/fake/logs/bridge.log'
      }, 20);

      assert.equal(res.exists, true);
      assert.equal(res.content, 'Line 1\nLine 2\nLine 3\n');

      const output = loggedMessages.join('\n');
      assert.match(output, /--- Last 20 lines of \/fake\/logs\/bridge\.log ---/);
      assert.match(output, /Line 1\nLine 2\nLine 3/);
    });

    it('should support custom line count and fallback to readFileSync if exec fails', () => {
      const logger = createMockLogger();
      const mockFs = {
        existsSync: () => true,
        readFileSync: () => 'line 1\nline 2\nline 3\nline 4\nline 5'
      };

      const mockExec = () => {
        throw new Error('tail command failed');
      };

      const res = logs({
        fs: mockFs,
        exec: mockExec,
        logger,
        stdoutLog: '/fake/logs/bridge.log'
      }, 3);

      assert.equal(res.exists, true);
      assert.equal(res.content, 'line 3\nline 4\nline 5');
    });

    it('should log notice when stdout log file does not exist', () => {
      const logger = createMockLogger();
      const mockFs = {
        existsSync: () => false
      };

      const res = logs({
        fs: mockFs,
        logger,
        stdoutLog: '/fake/logs/bridge.log'
      });

      assert.equal(res.exists, false);

      const output = loggedMessages.join('\n');
      assert.match(output, /No log file found at \/fake\/logs\/bridge\.log yet\./);
    });

    it('should include stderr log output when stderr log file exists and is non-empty', () => {
      const logger = createMockLogger();
      const mockFs = {
        existsSync: (p) => p.includes('bridge.log') || p.includes('bridge.error.log'),
        readFileSync: (p) => p.includes('bridge.error.log') ? 'Error line 1\nError line 2' : 'Out line 1'
      };

      const res = logs({
        fs: mockFs,
        exec: null,
        logger,
        stdoutLog: '/fake/logs/bridge.log',
        stderrLog: '/fake/logs/bridge.error.log'
      }, 10);

      assert.equal(res.exists, true);
      assert.equal(res.errorContent, 'Error line 1\nError line 2');
      const output = loggedMessages.join('\n');
      assert.match(output, /--- Last 10 lines of errors/);
      assert.match(output, /Error line 1\nError line 2/);
    });
  });

  describe('runCli', () => {
    it('should route "install" command', () => {
      const mockFs = { existsSync: () => true, mkdirSync: () => {}, writeFileSync: () => {} };
      const mockExec = () => '';

      const res = runCli('install', {
        fs: mockFs,
        exec: mockExec,
        logger: createMockLogger(),
        plistPath: '/tmp/test.plist',
        stdoutLog: '/tmp/test.log'
      });

      assert.equal(res.success, true);
      assert.equal(res.plistPath, '/tmp/test.plist');
    });

    it('should route "uninstall" command', () => {
      const mockFs = { existsSync: () => false };
      const mockExec = () => '';

      const res = runCli('uninstall', {
        fs: mockFs,
        exec: mockExec,
        logger: createMockLogger()
      });

      assert.equal(res.success, true);
    });

    it('should route "status" command', () => {
      const mockExec = () => '100\t0\tcom.pilz.google-home-buttplug';

      const res = runCli('status', {
        exec: mockExec,
        logger: createMockLogger()
      });

      assert.equal(res.active, true);
      assert.equal(res.pid, 100);
    });

    it('should route "logs" command with lines option', () => {
      const mockFs = { existsSync: () => true };
      const mockExec = () => 'tail content';

      const res = runCli('logs', {
        fs: mockFs,
        exec: mockExec,
        logger: createMockLogger(),
        lines: 10
      });

      assert.equal(res.exists, true);
      assert.equal(res.content, 'tail content');
    });

    it('should display usage for unknown command', () => {
      const logger = createMockLogger();
      const res = runCli('foobar', { logger });

      assert.equal(res.usage, true);
      assert.match(res.message, /Usage: node scripts\/service\.js/);
      const output = loggedMessages.join('\n');
      assert.match(output, /Usage: node scripts\/service\.js \[install\|uninstall\|status\|logs\]/);
    });

    it('should display usage for empty or undefined command', () => {
      const logger = createMockLogger();
      const res = runCli(undefined, { logger });

      assert.equal(res.usage, true);
      assert.match(res.message, /Usage: node scripts\/service\.js/);
    });
  });

  describe('Direct Execution CLI (require.main === module)', () => {
    it('should execute CLI via child_process and print usage when called with invalid argument', async () => {
      const scriptFile = path.resolve(__dirname, '../scripts/service.js');
      const procResult = await new Promise((resolve) => {
        execFile(process.execPath, [scriptFile, 'invalid-arg'], (error, stdout, stderr) => {
          resolve({ error, stdout, stderr });
        });
      });

      assert.equal(procResult.error, null);
      assert.match(procResult.stdout, /Usage: node scripts\/service\.js \[install\|uninstall\|status\|logs\]/);
    });
  });
});
