'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const {
  classifyEngineAvailability,
  engineBlocksOnboarding
} = loadTs('src/shared/engineAvailability.ts');
const { toolCatalog } = loadTs('src/shared/toolCatalog.ts');
const { AGENT_PROVIDER_PRESETS, canReceiveInbox } = loadTs('src/shared/agentProvider.ts');

// Build what `tools:status` returns for a machine where `found` lists the only
// binaries present. Mirrors the main-process handler's shape without electron.
function statusesFor(found) {
  return toolCatalog().map((spec) => ({
    ...spec,
    installCommand: spec.install.posix,
    found: !!spec.bin && found.includes(spec.bin),
    path: spec.bin && found.includes(spec.bin) ? `/usr/local/bin/${spec.bin}` : null
  }));
}

test('an installed engine is installed, whatever its installer story', () => {
  const s = statusesFor(['claude', 'gemini']);
  assert.equal(classifyEngineAvailability(s, 'claude').state, 'installed');
  assert.equal(classifyEngineAvailability(s, 'gemini').state, 'installed');
  assert.equal(classifyEngineAvailability(s, 'gemini').path, '/usr/local/bin/gemini');
});

test('a missing engine with an installer installs on first run and does not block', () => {
  const s = statusesFor([]);
  for (const id of ['claude', 'codex', 'gemini']) {
    const a = classifyEngineAvailability(s, id);
    assert.equal(a.state, 'installs-on-first-run', id);
    assert.ok(a.installCommand.length > 0, id);
    assert.equal(engineBlocksOnboarding(a), false, id);
  }
});

test('an engine with no installer blocks the wizard but links to the docs', () => {
  // Every kept engine ships an installer since Grok and Antigravity went
  // (owner, 2026-11-11), so the dead end is checked on a row with none.
  const s = statusesFor([]).map((row) => row.id === 'engine:gemini' ? { ...row, installCommand: '' } : row);
  for (const id of ['gemini']) {
    const a = classifyEngineAvailability(s, id);
    assert.equal(a.state, 'not-installable', id);
    assert.equal(engineBlocksOnboarding(a), true, id);
    assert.match(a.docsUrl ?? '', /^https:\/\//, `${id} links to install instructions`);
  }
});

test('every engine the wizard offers links to install instructions', () => {
  const s = statusesFor([]);
  for (const p of AGENT_PROVIDER_PRESETS.filter((p) => canReceiveInbox(p.id))) {
    const a = classifyEngineAvailability(s, p.id);
    assert.match(a.docsUrl ?? '', /^https:\/\//, `${p.id} has a docs link`);
  }
});

test('no probe result means unknown, and unknown never blocks', () => {
  const a = classifyEngineAvailability(undefined, 'gemini');
  assert.equal(a.state, 'unknown');
  assert.equal(engineBlocksOnboarding(a), false);
  // a probe that ran but lacks the row behaves the same
  assert.equal(classifyEngineAvailability([], 'gemini').state, 'unknown');
});
