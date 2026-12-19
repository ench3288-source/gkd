import assert from 'node:assert/strict';
import test from 'node:test';
import { DnsRuleEngine } from './dnsRuleEngine.ts';
import {
  applySubscriptionUpdateSafely,
  detectRuleConflicts,
  parseRuleBundle,
} from './ruleManagement.ts';
import type { RuleSubscription } from '../types/adblock.ts';

test('parses custom JSON DNS rule bundle with version and reports format errors', () => {
  const raw = JSON.stringify({
    name: '测试 DNS 规则包',
    version: '1.4.0',
    author: 'Tester',
    domains: ['||ads.example.com^', 'not a valid domain', '0.0.0.0 tracker.test.cn'],
    whitelist: ['allow.ads.example.com'],
  });
  const result = parseRuleBundle(raw);
  assert.equal(result.ok, true);
  assert.equal(result.data.name, '测试 DNS 规则包');
  assert.equal(result.data.versionLabel, 'v1.4.0');
  assert.equal(result.data.author, 'Tester');
  assert.deepEqual(result.data.dnsDomains, ['*.ads.example.com', 'tracker.test.cn']);
  assert.deepEqual(result.data.dnsWhitelistDomains, ['allow.ads.example.com']);
  assert.equal(result.data.formatIssues.length, 1);
  assert.match(result.data.formatIssues[0], /not a valid domain/);
});

test('rejects malformed JSON and empty rule bundles', () => {
  const badJson = parseRuleBundle('{ invalid json');
  assert.equal(badJson.ok, false);
  assert.match(badJson.error, /语法错误/);

  const emptyBundle = parseRuleBundle('{"name":"空包","version":1}');
  assert.equal(emptyBundle.ok, false);
  assert.match(emptyBundle.error, /未包含任何有效规则/);
});

test('preserves last valid version when subscription update fails', () => {
  const existing: RuleSubscription = {
    id: 'sub-1',
    name: '稳定订阅',
    url: 'https://example.com/rules.json',
    version: 3,
    versionLabel: 'v3',
    author: 'Maintainer',
    ruleCount: 2,
    groupCount: 1,
    enabled: true,
    lastUpdatedAt: 1000,
    lastAttemptAt: 1000,
    lastError: null,
    sourceType: 'remote',
    dnsDomains: ['*.ad.example.com', 'track.example.com'],
    dnsWhitelistDomains: [],
  };

  // Simulate failed update (network/format error)
  const failed = applySubscriptionUpdateSafely(existing, {
    ok: false,
    error: 'HTTP 502 Bad Gateway',
    attemptedAt: 2000,
  });

  assert.equal(failed.version, 3);
  assert.equal(failed.versionLabel, 'v3');
  assert.equal(failed.ruleCount, 2);
  assert.deepEqual(failed.dnsDomains, ['*.ad.example.com', 'track.example.com']);
  assert.equal(failed.lastUpdatedAt, 1000);
  assert.equal(failed.lastAttemptAt, 2000);
  assert.equal(failed.preservedPreviousVersion, true);
  assert.equal(failed.lastError, 'HTTP 502 Bad Gateway');

  // Verify DNS engine still blocks using the preserved previous valid version!
  const engine = new DnsRuleEngine([], [], [], [failed]);
  assert.equal(engine.match('banner.ad.example.com').decision, 'block');
});

test('backs up previous valid snapshot on successful version upgrade', () => {
  const existing: RuleSubscription = {
    id: 'sub-1',
    name: '稳定订阅',
    url: 'https://example.com/rules.json',
    version: 1,
    versionLabel: 'v1',
    author: null,
    ruleCount: 1,
    groupCount: 1,
    enabled: true,
    lastUpdatedAt: 1000,
    lastError: null,
    sourceType: 'remote',
    dnsDomains: ['old-ad.example.com'],
    dnsWhitelistDomains: [],
  };

  const parsed = parseRuleBundle(
    JSON.stringify({
      name: '稳定订阅',
      version: 2,
      domains: ['new-ad.example.com', 'track.example.org'],
    }),
  );
  assert.equal(parsed.ok, true);

  const upgraded = applySubscriptionUpdateSafely(existing, {
    ok: true,
    data: parsed.data,
    fetchedAt: 5000,
  });
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.ruleCount, 2);
  assert.equal(upgraded.preservedPreviousVersion, false);
  assert.equal(upgraded.lastValidSnapshot?.version, 1);
  assert.deepEqual(upgraded.lastValidSnapshot?.dnsDomains, ['old-ad.example.com']);
});

test('detects exact and wildcard conflicts between whitelist and blacklist/subscriptions', () => {
  const now = Date.now();
  const conflicts = detectRuleConflicts(
    [
      { id: 'b1', domain: '*.ads.example.com', note: '', enabled: true, createdAt: now },
      { id: 'b2', domain: 'exact.test.com', note: '', enabled: true, createdAt: now },
    ],
    [
      { id: 'w1', domain: 'cdn.ads.example.com', note: '', enabled: true, createdAt: now },
      { id: 'w2', domain: 'exact.test.com', note: '', enabled: true, createdAt: now },
    ],
    [],
    [
      {
        id: 's1',
        name: '广告订阅',
        url: 'local://imported',
        version: 1,
        author: null,
        ruleCount: 1,
        groupCount: 1,
        enabled: true,
        lastUpdatedAt: now,
        lastError: null,
        sourceType: 'imported',
        dnsDomains: ['exact.test.com'],
        dnsWhitelistDomains: [],
      },
    ],
  );

  assert.equal(conflicts.length, 3);
  assert.ok(conflicts.some((c) => c.domain === 'cdn.ads.example.com' && c.kind === 'whitelist-overrides-wildcard'));
  assert.ok(conflicts.some((c) => c.domain === 'exact.test.com' && c.kind === 'exact'));
});

test('connects full subscription DNS rules directly to DNS engine beyond preview truncation', () => {
  const domains = Array.from({ length: 45 }, (_, i) => `ad-node-${i}.example.net`);
  const parsed = parseRuleBundle(
    JSON.stringify({ name: '大规则包', version: 1, domains }),
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.dnsDomains.length, 45);

  const engine = new DnsRuleEngine(
    [],
    [],
    [],
    [
      {
        id: 'big-sub',
        name: '大规则包',
        url: 'local://imported',
        version: 1,
        author: null,
        ruleCount: 45,
        groupCount: 1,
        enabled: true,
        lastUpdatedAt: Date.now(),
        lastError: null,
        sourceType: 'imported',
        dnsDomains: parsed.data.dnsDomains,
        dnsWhitelistDomains: [],
      },
    ],
  );

  // Rule #44 is well beyond the old 12-line preview truncation limit
  assert.equal(engine.match('ad-node-44.example.net').decision, 'block');
  assert.equal(engine.match('clean.example.net').decision, 'pass');
});

test('parses AdGuard DNS Filter and OISD ABP syntax with Title, Version, and modifiers', () => {
  const sampleFilter = [
    '! Title: AdGuard DNS filter',
    '! Version: 2.0.50.1',
    '! Homepage: https://github.com/AdguardTeam/AdguardSDNSFilter',
    '||ads.doubleclick.net^$important',
    '||telemetry.example.org^',
    '@@||consent.example.org^$important',
    '##.ad-banner',
    '/^https?:\\/\\/regex\\.example/',
  ].join('\n');

  const parsed = parseRuleBundle(sampleFilter);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.name, 'AdGuard DNS filter');
  assert.equal(parsed.data.versionLabel, 'v2.0.50.1');
  assert.deepEqual(parsed.data.dnsDomains, ['*.ads.doubleclick.net', '*.telemetry.example.org']);
  assert.deepEqual(parsed.data.dnsWhitelistDomains, ['*.consent.example.org']);
  assert.equal(parsed.data.formatIssues.length, 0);
});
