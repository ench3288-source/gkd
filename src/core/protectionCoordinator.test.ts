import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFilteringAlerts,
  buildModuleHealth,
  buildRealStatsReport,
  formatLogsAsCsv,
} from './protectionCoordinator.ts';
import { DEFAULT_SETTINGS, INITIAL_STORE_STATE, type InterceptionLog } from '../types/adblock.ts';

test('buildModuleHealth reports healthy, stopped, warning, and offline states accurately', () => {
  const stopped = buildModuleHealth(
    INITIAL_STORE_STATE,
    [],
    { online: true, lastChangedAt: null, recoveryCount: 0, lastRecoveredAt: null },
  );
  assert.equal(stopped.find((m) => m.id === 'dns')?.severity, 'stopped');
  assert.equal(stopped.find((m) => m.id === 'splash')?.severity, 'stopped');
  assert.equal(stopped.find((m) => m.id === 'network')?.severity, 'ok');

  const activeOffline = buildModuleHealth(
    {
      ...INITIAL_STORE_STATE,
      settings: {
        ...DEFAULT_SETTINGS,
        masterEnabled: true,
        dnsFilterEnabled: true,
        splashAdEnabled: true,
      },
    },
    [],
    { online: false, lastChangedAt: 1000, recoveryCount: 1, lastRecoveredAt: 900 },
  );
  assert.equal(activeOffline.find((m) => m.id === 'dns')?.statusText, '等待网络恢复');
  assert.equal(activeOffline.find((m) => m.id === 'splash')?.statusText, '未配置授权范围');
  assert.equal(activeOffline.find((m) => m.id === 'network')?.severity, 'error');
});

test('buildFilteringAlerts surfaces real offline, invalid upstream, subscription failure, and conflict alerts', () => {
  const alerts = buildFilteringAlerts(
    {
      ...INITIAL_STORE_STATE,
      settings: {
        ...DEFAULT_SETTINGS,
        masterEnabled: true,
        dnsFilterEnabled: true,
        splashAdEnabled: true,
        dnsUpstreamId: 'custom',
        customDnsUpstream: 'invalid-url',
      },
      subscriptions: [
        {
          id: 's1',
          name: '测试订阅',
          url: 'https://example.com/list.txt',
          version: 1,
          author: null,
          ruleCount: 10,
          groupCount: 1,
          enabled: true,
          lastUpdatedAt: 1000,
          lastError: 'HTTP 503',
          sourceType: 'remote',
        },
      ],
    },
    [
      {
        id: 'c1',
        domain: 'ads.example.com',
        whitelistRule: 'ads.example.com',
        blacklistRule: '*.example.com',
        kind: 'whitelist-overrides-wildcard',
        resolution: 'whitelist wins',
      },
    ],
    { online: false, lastChangedAt: 1000, recoveryCount: 0, lastRecoveredAt: null },
  );

  const ids = new Set(alerts.map((a) => a.id));
  assert.equal(ids.has('network-offline'), true);
  assert.equal(ids.has('dns-upstream-invalid'), true);
  assert.equal(ids.has('subscription-errors'), true);
  assert.equal(ids.has('rule-conflicts'), true);
  assert.equal(ids.has('splash-no-scope'), true);
});

test('buildRealStatsReport strictly excludes verificationOnly logs from real KPI totals', () => {
  const now = new Date('2026-12-19T12:00:00Z').getTime();
  const logs: InterceptionLog[] = [
    {
      id: '1',
      domain: 'ads.a.com (A/DoH)',
      ruleName: '黑名单',
      filterType: 'dns',
      action: 'blocked',
      timestamp: now,
    },
    {
      id: '2',
      domain: 'www.b.com (A/DoH)',
      ruleName: '放行',
      filterType: 'dns',
      action: 'allowed',
      timestamp: now,
    },
    {
      id: '3',
      domain: 'com.demo.news',
      appId: 'com.demo.news',
      ruleName: '开屏精确规则',
      filterType: 'splash',
      action: 'skipped',
      timestamp: now - 86_400_000,
    },
    {
      id: '4',
      domain: 'com.demo.news',
      appId: 'com.demo.news',
      ruleName: '验证测试',
      filterType: 'splash',
      action: 'skipped',
      verificationOnly: true,
      timestamp: now,
    },
  ];

  const report = buildRealStatsReport(logs, now);
  assert.equal(report.todayRealBlocked, 1);
  assert.equal(report.totalRealBlocked, 2);
  assert.equal(report.totalDnsBlocked, 1);
  assert.equal(report.totalDnsAllowed, 1);
  assert.equal(report.totalSplashSkipped, 1);
  assert.equal(report.verificationRunsCount, 1);
  assert.equal(report.dailyBuckets.length, 7);
  assert.equal(report.topTargets[0]?.count, 1);
});

test('formatLogsAsCsv includes UTF-8 BOM and properly escapes quotes', () => {
  const csv = formatLogsAsCsv([
    {
      id: 'x',
      domain: 'ads.example.com',
      ruleName: '含"引号"的规则',
      filterType: 'dns',
      action: 'blocked',
      timestamp: 1700000000000,
    },
  ]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('"含""引号""的规则"'), true);
});
