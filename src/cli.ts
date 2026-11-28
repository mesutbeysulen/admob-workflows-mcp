#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { parseArgs } from 'node:util';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { configPath, loadConfig, saveConfig, type Config } from './config.js';
import { SCOPES, accessTokenProvider, authorizationUrl, exchangeCode, pkce, readClientFile, readToken, saveToken, waitForCode } from './oauth.js';
import { AdmobClient } from './admob.js';
import { createServer } from './server.js';

const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const HELP = `admob-mcp ${VERSION}

Usage: admob-mcp <command> [options] [--config /absolute/config.json]

  serve                              Start the stdio MCP server (default)
  auth-setup --client-file PATH      Sign in with Google in the browser and save a refresh token
             [--readonly]            Ask only for read and report access (no app or ad unit creation)
             [--publisher pub-…]     Pick the AdMob account when the Google account has several
  doctor                             Check the token and list AdMob accounts
  install-skill [--target claude|codex|agents|all] [--dir PATH]
                                     Copy the admob-integration skill for Claude Code or Codex

Config: ~/.admob-mcp/config.json (or ADMOB_MCP_CONFIG). Tokens stay in ~/.admob-mcp with owner-only permissions.`;

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  config: { type: 'string' }, 'client-file': { type: 'string' }, readonly: { type: 'boolean' }, publisher: { type: 'string' },
  target: { type: 'string' }, dir: { type: 'string' }, help: { type: 'boolean' }, version: { type: 'boolean' },
} });
const command = positionals[0] ?? 'serve';

function api(config: Config) { return new AdmobClient(accessTokenProvider(readClientFile(config.clientFile), config.tokenFile)); }
function openBrowser(url: string): void {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  execFile(opener, [url], () => { /* the URL is also printed */ });
}

async function authSetup(): Promise<void> {
  const clientFile = values['client-file'];
  if (!clientFile || !isAbsolute(clientFile)) throw new Error('Pass --client-file /absolute/path/client_secret.json (Google Cloud > Credentials > OAuth client ID > Desktop app).');
  const client = readClientFile(clientFile);
  const scopes = [SCOPES.readonly, SCOPES.report, ...(values.readonly ? [] : [SCOPES.monetization])];
  const { verifier, challenge } = pkce();
  const state = randomBytes(16).toString('hex');
  const callback = await waitForCode(state);
  const url = authorizationUrl(client, callback.redirectUri, scopes, challenge, state);
  console.error(`Opening Google sign-in. If no browser opens, visit:\n${url}\n`);
  openBrowser(url);
  try {
    const token = await exchangeCode(client, await callback.code, verifier, callback.redirectUri);
    const file = configPath(values.config);
    const tokenFile = join(dirname(file), 'token.json');
    saveToken(tokenFile, token);
    const previous = existsSync(file) ? loadConfig(file) : undefined;
    const config: Config = { clientFile: resolve(clientFile), tokenFile, allowWrites: previous?.allowWrites ?? true, ...(values.publisher ?? previous?.publisherId ? { publisherId: values.publisher ?? previous?.publisherId } : {}) };
    saveConfig(config, file);
    const accounts = await api(config).accounts();
    console.log(JSON.stringify({ config: file, scopes: token.scopes, writes: token.scopes.includes(SCOPES.monetization) && config.allowWrites,
      accounts: accounts.map(a => a.publisherId), next: ['Register the MCP server in your client (see README).', 'Optional: admob-mcp install-skill'] }, null, 2));
  } finally { callback.close(); }
}

function installSkill(): void {
  const source = fileURLToPath(new URL('../skills/admob-integration', import.meta.url));
  const targets: Record<string, string> = { claude: join(homedir(), '.claude', 'skills'), codex: join(homedir(), '.codex', 'skills'), agents: join(homedir(), '.agents', 'skills') };
  const chosen = values.dir ? [values.dir] : (values.target ?? 'all') === 'all' ? Object.values(targets).filter(dir => existsSync(dirname(dir))) : [targets[values.target!]];
  if (chosen.some(dir => !dir)) throw new Error('Target is claude, codex, agents or all.');
  const installed = chosen.map(dir => { const to = join(dir!, 'admob-integration'); mkdirSync(dir!, { recursive: true }); cpSync(source, to, { recursive: true }); return to; });
  console.log(JSON.stringify({ installed, note: 'Restart the assistant or start a new session to load the skill.' }, null, 2));
}

async function main(): Promise<void> {
  if (values.version) { console.log(VERSION); return; }
  if (values.help || command === 'help') { console.log(HELP); return; }
  if (command === 'auth-setup') return authSetup();
  if (command === 'install-skill') return installSkill();
  if (command === 'doctor') {
    const config = loadConfig(values.config);
    const token = readToken(config.tokenFile);
    const accounts = await api(config).accounts();
    console.log(JSON.stringify({ config: configPath(values.config), accounts: accounts.map(a => ({ publisherId: a.publisherId, currency: a.currencyCode })),
      canCreate: token.scopes.includes(SCOPES.monetization) && config.allowWrites,
      note: 'Creating apps and ad units also needs Google to grant API create access; without it those tools return console steps.' }, null, 2));
    return;
  }
  if (command === 'serve') {
    const file = configPath(values.config);
    // Config and token are read per call, so auth-setup or edits apply without restarting the client.
    serveStdio(() => createServer({ config: () => loadConfig(file), api: () => api(loadConfig(file)) }));
    return;
  }
  throw new Error(`Unknown command ${command}. Run admob-mcp --help.`);
}
main().catch(error => { console.error(error instanceof Error ? error.message : 'Command failed'); process.exitCode = 1; });
