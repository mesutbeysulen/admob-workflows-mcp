import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('server.json matches package.json for the MCP Registry', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const server = JSON.parse(readFileSync('server.json', 'utf8'));
  assert.equal(server.name, pkg.mcpName);
  assert(server.description.length <= 100);
  assert.equal(server.version, pkg.version);
  assert.deepEqual([server.packages[0].identifier, server.packages[0].version], [pkg.name, pkg.version]);
});
