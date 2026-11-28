import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const absolutePath = z.string().refine(isAbsolute, 'Use an absolute path');
export const configSchema = z.object({
  /** OAuth client JSON downloaded from Google Cloud (Desktop app type). Read from disk, never printed. */
  clientFile: absolutePath,
  /** Refresh token written by auth-setup with owner-only permissions. */
  tokenFile: absolutePath,
  /** AdMob publisher ID such as pub-1234567890123456; chosen automatically when the account has one. */
  publisherId: z.string().regex(/^pub-\d{10,20}$/).optional(),
  /** Creating apps and ad units. On by default; the assistant still shows each change before making it. */
  allowWrites: z.boolean().default(true),
}).strict();
export type Config = z.infer<typeof configSchema>;

export const DEFAULT_DIR = resolve(homedir(), '.admob-mcp');
export const DEFAULT_CONFIG = join(DEFAULT_DIR, 'config.json');

export function configPath(path?: string): string {
  const chosen = path ?? process.env.ADMOB_MCP_CONFIG ?? DEFAULT_CONFIG;
  if (!isAbsolute(chosen)) throw new Error('Config path must be absolute.');
  return chosen;
}
export function loadConfig(path?: string): Config {
  const file = configPath(path);
  if (!existsSync(file)) throw new Error(`No config at ${file}. Run: admob-mcp auth-setup --client-file /absolute/client_secret.json`);
  return configSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}
/** Writes a JSON file atomically and readable only by its owner. */
export function writePrivateJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = join(dirname(file), `.${randomUUID()}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  renameSync(temporary, file);
}
export function saveConfig(config: Config, path?: string): void {
  writePrivateJson(configPath(path), configSchema.parse(config));
}
