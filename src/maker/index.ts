/**
 * taptap-maker entry.
 *
 * Starts Maker MCP server mode.
 */

import { fileURLToPath } from 'node:url';
import { startMakerMcpServer } from './server/mcp.js';
import { formatCliError, runMakerCli } from './cli/commands.js';
import { runPreviewSupervisor } from './preview/session.js';
import { runConsoleSupervisor } from './console/cli.js';
import { previewProject } from './preview/protocol.js';
import { appendMakerCrashLog } from './crashLog.js';
import { maybeHandoffToInstalledMakerMcp } from './legacyHandoff.js';
import { loadConfig } from '../mcp-proxy/config.js';
import { TapTapMCPProxy } from '../mcp-proxy/proxy.js';
import { MAKER_PROXY_RUNTIME_OPTIONS } from './proxyPolicy.js';
import {
  installParentDeathWatchdog,
  installProxyStdinExitHandler,
  isDisconnectedStdioError,
  logLifecycleEvent,
} from './lifecycle.js';

declare const __MAKER_VERSION__: string | undefined;
declare const __MAKER_BUNDLE_URL__: string | undefined;

const VERSION = typeof __MAKER_VERSION__ !== 'undefined' ? __MAKER_VERSION__ : 'dev';

installCrashLogging();

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const currentEntries = [
    typeof __MAKER_BUNDLE_URL__ !== 'undefined' ? fileURLToPath(__MAKER_BUNDLE_URL__) : undefined,
    process.argv[1],
  ];
  const handoff = await maybeHandoffToInstalledMakerMcp({
    argv,
    version: VERSION,
    currentEntries,
  });
  if (handoff.handedOff) {
    if (handoff.signal) {
      if (process.platform !== 'win32') {
        try {
          process.kill(process.pid, handoff.signal);
          return;
        } catch {
          // Fall through to non-zero exit if self-signal fails.
        }
      }
      process.exitCode = 1;
      return;
    }
    process.exitCode = handoff.exitCode ?? 0;
    return;
  }

  const command = process.argv[2];

  if (command === '__maker-console-server') {
    await runConsoleSupervisor();
    return;
  }

  if (command === '__maker-preview-supervisor') {
    await runPreviewSupervisor(previewProject(process.argv[3] || ''), process.argv[4]);
    return;
  }

  if (!command) {
    await startMakerMcpServer();
    return;
  }

  if (command === '__maker-proxy') {
    process.argv.splice(2, 1);
    await startEmbeddedProxy();
    return;
  }

  await runMakerCli(process.argv.slice(2));
}

async function startEmbeddedProxy(): Promise<void> {
  const config = await loadConfig();
  const proxy = new TapTapMCPProxy(config, MAKER_PROXY_RUNTIME_OPTIONS);
  await proxy.start();

  const cleanup = (source = 'proxy-signal'): void => {
    logLifecycleEvent(source, 'Embedded Maker proxy received shutdown signal; exiting.');
    proxy.cleanup();
    process.exit(0);
  };

  installProxyStdinExitHandler(proxy);
  installParentDeathWatchdog(proxy);
  process.on('SIGINT', () => cleanup('proxy-sigint'));
  process.on('SIGTERM', () => cleanup('proxy-sigterm'));
}

main().catch((error) => {
  logCrash('main.catch', error);
  safeWriteStderr(`❌ ${formatCliError(error)}\n`);
  process.exit(1);
});

function installCrashLogging(): void {
  installStdioErrorHandler(process.stdout, 'stdout-error');
  installStdioErrorHandler(process.stderr, 'stderr-error');
  installStdinErrorHandler();

  let handlingFatalError = false;
  process.on('uncaughtException', (error) => {
    logCrash('uncaughtException', error);
    if (isDisconnectedStdioError(error)) {
      logLifecycleEvent('uncaughtException-stdio-closed', 'Maker stdio disconnected; exiting.');
      process.exit(0);
    }
    if (handlingFatalError) {
      logCrash('uncaughtException-recursive', error);
      process.exit(1);
    }
    handlingFatalError = true;
    safeWriteStderr(`❌ Uncaught Maker MCP error: ${error.message}\n`);
    handlingFatalError = false;
  });

  process.on('unhandledRejection', (reason) => {
    logCrash('unhandledRejection', reason);
    if (isDisconnectedStdioError(reason)) {
      logLifecycleEvent('unhandledRejection-stdio-closed', 'Maker stdio disconnected; exiting.');
      process.exit(0);
    }
    if (handlingFatalError) {
      logCrash('unhandledRejection-recursive', reason);
      process.exit(1);
    }
    handlingFatalError = true;
    safeWriteStderr(
      `❌ Unhandled Maker MCP rejection: ${reason instanceof Error ? reason.message : String(reason)}\n`
    );
    handlingFatalError = false;
  });
}

function installStdioErrorHandler(
  stream: NodeJS.WriteStream,
  source: 'stdout-error' | 'stderr-error'
): void {
  stream.on('error', (error) => {
    logCrash(source, error);
    if (isDisconnectedStdioError(error)) {
      process.exit(0);
    }
  });
}

function installStdinErrorHandler(): void {
  // Reads on a detached TTY fail with EIO/ENXIO; without a listener the stream error
  // escalates to uncaughtException and an orphaned interactive CLI can spin forever.
  process.stdin.on('error', (error) => {
    logCrash('stdin-error', error);
    if (isDisconnectedStdioError(error)) {
      logLifecycleEvent('stdin-error-disconnected', 'Maker stdin became unreadable; exiting.');
      process.exit(0);
    }
  });
}

function safeWriteStderr(message: string): void {
  try {
    process.stderr.write(message);
  } catch (error) {
    logCrash('stderr-write-failed', error);
    if (isDisconnectedStdioError(error)) {
      process.exit(0);
    }
  }
}

function logCrash(source: string, error: unknown): void {
  try {
    appendMakerCrashLog(source, error);
  } catch {
    // Last-resort crash logging must never create another crash.
  }
}
