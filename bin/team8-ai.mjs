#!/usr/bin/env node
// `team8-ai <setup|uninstall|console|measure> [flags]`, or no command to run the console in the foreground.
// The built server runs its own main only when started as itself, so this runs it, passing every argument on.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = path.join(root, 'plugin', 'dist', 'server', 'index.js');
const { status } = spawnSync(process.execPath, [server, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(status ?? 1);
