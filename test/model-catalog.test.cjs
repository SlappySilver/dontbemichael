'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const catalog = require('../src/shared/modelCatalog.json');

const {
  modelsForProvider,
  modelsForProviderAtVersion,
  runningAppVersion
} = loadTs('src/renderer/src/store/config.ts');

/** Exactly what each picker offers, as `[id, label]` pairs — the providers
 *  whose full list no other test pins (provider-config.test.cjs pins
 *  codex/gemini).
 *
 *  This started as the record of what the hardcoded TypeScript arrays offered
 *  before they moved into JSON, and it keeps that job: the ids here are the
 *  exact `--model` values the CLIs are invoked with, so a typo in the catalog is
 *  a model that silently fails to spawn. Adding a model means adding it here
 *  too, ON PURPOSE — that is the point of the list, not friction to route
 *  around. It pins the BAKED catalog; the remote overlay is tested separately in
 *  model-catalog-remote.test.cjs. */
const SHIPPED = {
  claude: [
    ["claude-opus-5-5", "Opus 5.5 · 1M"],
    ["claude-fable-5-2", "Fable 5.2"],
    ["claude-fable-5-1", "Fable 5.1"],
    ["claude-fable-5", "Fable 5"],
    ["claude-opus-5", "Opus 5 · 1M"],
    ["claude-opus-4-8", "Opus 4.8"],
    ["claude-opus-4-8[1m]", "Opus 4.8 · 1M"],
    ["claude-sonnet-5-5", "Sonnet 5.5"],
    ["claude-sonnet-5", "Sonnet 5"],
    ["claude-sonnet-4-6", "Sonnet 4.6"],
    ["claude-sonnet-4-6[1m]", "Sonnet 4.6 · 1M"],
    ["claude-haiku-5-5", "Haiku 5.5"],
    ["claude-haiku-4-5-20251001", "Haiku 4.5"]
  ]
};

/** A stand-in catalog: the real one is deliberately all-unbounded (the port had
 *  to be behaviour-identical), so the version bounds can only be exercised
 *  against models invented here. `modelsForProviderAtVersion` takes the provider
 *  map as its last argument for exactly this reason — the test drives the real
 *  filter, not a copy of it. */
const BOUNDED = {
  claude: [
    { id: 'unbounded', label: 'Unbounded', minAppVersion: null, maxAppVersion: null },
    { id: 'no-bound-keys', label: 'No bound keys at all' },
    { id: 'since-0.5.0', label: 'Ships in a later release', minAppVersion: '0.5.0', maxAppVersion: null },
    { id: 'since-0.4.5', label: 'Ships in this release', minAppVersion: '0.4.5', maxAppVersion: null },
    { id: 'until-0.4.4', label: 'Retired one release ago', minAppVersion: null, maxAppVersion: '0.4.4' },
    { id: 'until-0.4.5', label: 'Retired after this release', minAppVersion: null, maxAppVersion: '0.4.5' },
    { id: 'window', label: 'Only inside a window', minAppVersion: '0.4.0', maxAppVersion: '0.4.9' }
  ]
};

const ids = (models) => models.map((model) => model.id);

test('the pickers offer exactly the models the catalog names', () => {
  for (const [provider, expected] of Object.entries(SHIPPED)) {
    assert.deepEqual(
      modelsForProvider(provider).map((model) => [model.id, model.label]),
      expected,
      provider
    );
  }
});

test('#774: the newest Claude model leads each tier, so advice suggests it', () => {
  // teamAdvice.nextTier takes the first model of a tier as its newest.
  const firstOf = (tier) => catalog.providers.claude.find((m) => m.tier === tier)?.id;
  assert.equal(firstOf('top'), 'claude-opus-5-5');
  assert.equal(firstOf('middle'), 'claude-sonnet-5-5');
  assert.equal(firstOf('small'), 'claude-haiku-5-5');
  const remote = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'docs', 'model-catalog.json'), 'utf8'));
  assert.deepEqual(remote.providers, catalog.providers, 'the online list and the built-in one match');
});

test('the Claude list still offers the 1M-context assistant model', () => {
  assert.ok(ids(modelsForProvider('claude')).some((id) => id.endsWith('[1m]')));
});

test('the catalog is the schema config.ts expects', () => {
  assert.equal(catalog.version, 1);
  assert.deepEqual(
    Object.keys(catalog.providers).sort(),
    ['claude', 'codex', 'gemini'].sort()
  );
});

test('a model is offered only by the app versions its bounds cover', () => {
  assert.deepEqual(ids(modelsForProviderAtVersion('claude', '0.4.5', BOUNDED)), [
    'unbounded',
    'no-bound-keys',
    'since-0.4.5',
    'until-0.4.5',
    'window'
  ]);
  assert.deepEqual(ids(modelsForProviderAtVersion('claude', '0.5.0', BOUNDED)), [
    'unbounded',
    'no-bound-keys',
    'since-0.5.0',
    'since-0.4.5'
  ]);
  assert.deepEqual(ids(modelsForProviderAtVersion('claude', '0.3.0', BOUNDED)), [
    'unbounded',
    'no-bound-keys',
    'until-0.4.4',
    'until-0.4.5'
  ]);
});

test('both bounds are inclusive of the release named in them', () => {
  assert.ok(ids(modelsForProviderAtVersion('claude', '0.4.5', BOUNDED)).includes('since-0.4.5'));
  assert.ok(ids(modelsForProviderAtVersion('claude', '0.4.5', BOUNDED)).includes('until-0.4.5'));
  assert.ok(!ids(modelsForProviderAtVersion('claude', '0.4.4', BOUNDED)).includes('since-0.4.5'));
  assert.ok(!ids(modelsForProviderAtVersion('claude', '0.4.6', BOUNDED)).includes('until-0.4.5'));
});

test('a version the filter cannot read hides nothing', () => {
  // A picker that silently loses every model is far worse than one that offers
  // a model the running build cannot use, so an unreadable version fails open.
  assert.deepEqual(ids(modelsForProviderAtVersion('claude', '', BOUNDED)), ids(BOUNDED.claude));
});

test('an unknown provider falls back to the Claude list', () => {
  assert.deepEqual(modelsForProvider('not-a-provider'), modelsForProvider('claude'));
  // A removed engine is no different (owner, 2026-11-11).
  assert.deepEqual(modelsForProvider('custom'), modelsForProvider('claude'));
});

test('the filter reads the version the app was built with', () => {
  // electron-vite defines __APP_VERSION__ from package.json at build time; the
  // renderer already reads it that way for the update badge.
  globalThis.__APP_VERSION__ = '1.2.3';
  try {
    assert.equal(runningAppVersion(), '1.2.3');
  } finally {
    delete globalThis.__APP_VERSION__;
  }
  assert.equal(runningAppVersion(), '');
});
