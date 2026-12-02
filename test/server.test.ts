import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('stdio server lists tools and serves local tools without signing in', { timeout: 20000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'admob-srv-'));
  const client = new Client({ name: 'test', version: '1' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [resolve('dist/cli.js'), 'serve', '--config', join(dir, 'config.json')], stderr: 'pipe' });
  try {
    await client.connect(transport);
    const tools = (await client.listTools()).tools;
    assert.deepEqual(tools.map(t => t.name).sort(), ['accounts_list', 'ad_unit_create', 'ad_units_list', 'app_ads_txt', 'app_create', 'apps_list', 'earnings_report', 'integration_guide', 'store_checklist', 'test_ad_units'].sort());
    assert(tools.filter(t => t.name.endsWith('_create')).every(t => t.annotations?.readOnlyHint === false));
    for (const tool of tools) {
      for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const)
        assert.equal(typeof tool.annotations?.[hint], 'boolean', `${tool.name} missing ${hint}`);
      assert.equal(tool.annotations?.idempotentHint, true, `${tool.name} should be repeatable`);
    }
    assert.equal(tools.find(t => t.name === 'app_create')?.annotations?.destructiveHint, true);
    const ids = await client.callTool({ name: 'test_ad_units', arguments: {} });
    assert.match(JSON.stringify(ids.structuredContent), /3940256099942544/);
    const guide = await client.callTool({ name: 'integration_guide', arguments: { platform: 'IOS', formats: ['BANNER'] } });
    assert.equal(guide.isError, undefined);
    const needsAuth = await client.callTool({ name: 'apps_list', arguments: {} });
    assert.equal(needsAuth.isError, true);
    assert.match(JSON.stringify(needsAuth.content), /auth-setup/);
  } finally { await client.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('install-skill copies the skill into a chosen directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'admob-skill-'));
  try {
    const run = spawnSync(process.execPath, [resolve('dist/cli.js'), 'install-skill', '--dir', dir], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const skill = join(dir, 'admob-integration', 'SKILL.md');
    assert(existsSync(skill));
    assert.match(readFileSync(skill, 'utf8'), /^---\nname: admob-integration\n/);
    assert.match(spawnSync(process.execPath, [resolve('dist/cli.js'), '--help'], { encoding: 'utf8' }).stdout, /^admob-mcp \d+\.\d+\.\d+/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
