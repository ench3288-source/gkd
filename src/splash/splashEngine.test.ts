import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateSplashEvent,
  parseSplashSelector,
  validateSplashSelector,
  type SplashEnginePolicy,
} from './splashEngine.ts';
import type { LocalRule, SplashScreenEvent } from '../types/adblock.ts';

function makeRule(overrides: Partial<LocalRule>): LocalRule {
  return {
    id: overrides.id ?? 'r1',
    name: overrides.name ?? '测试规则',
    type: 'splash',
    target: overrides.target ?? 'com.demo.news',
    expression: overrides.expression ?? '[id="com.demo.news:id/btn_skip"][clickable=true]',
    description: '',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    activityIds: overrides.activityIds,
    adScreenKeyword: overrides.adScreenKeyword,
    precision: overrides.precision,
    tested: overrides.tested ?? true,
    cooldownMs: overrides.cooldownMs ?? 1500,
    maxTriggersPerLaunch: overrides.maxTriggersPerLaunch ?? 1,
  };
}

function makePolicy(overrides: Partial<SplashEnginePolicy> = {}): SplashEnginePolicy {
  return {
    serviceEnabled: true,
    executionMode: 'manual_confirm',
    authorizedPackages: ['com.demo.news'],
    allowFallbackRules: false,
    testedRulesOnly: true,
    splashWindowMs: 5000,
    defaultCooldownMs: 1500,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<SplashScreenEvent> = {}): SplashScreenEvent {
  return {
    packageName: 'com.demo.news',
    activityId: 'com.demo.news.ad.SplashActivity',
    elapsedSinceLaunchMs: 800,
    timestamp: 10_000,
    nodes: [
      { id: 'com.demo.news:id/ad_badge', text: '广告', clickable: false, visibleToUser: true },
      {
        id: 'com.demo.news:id/btn_skip',
        text: '跳过 3s',
        className: 'android.widget.TextView',
        clickable: true,
        enabled: true,
        visibleToUser: true,
      },
    ],
    ...overrides,
  };
}

test('parses and validates safe selector expressions and rejects invalid syntax', () => {
  const ok = parseSplashSelector(
    'TextView[id="com.demo.news:id/btn_skip"][text^="跳过"][text.length<8][clickable=true]',
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.selector.className, 'TextView');
    assert.equal(ok.selector.predicates.length, 4);
  }

  assert.equal(validateSplashSelector('[unknownField="x"]'), '不支持的属性字段：unknownField');
  assert.equal(validateSplashSelector('[text="未闭合]'), '选择器语法错误：引号未闭合');
  assert.equal(validateSplashSelector('[text="缺少括号"'), '选择器语法错误：方括号未闭合');
  assert.equal(validateSplashSelector('plainText'), '缺少属性匹配条件，例如 [id="..."] 或 [text="跳过"]');
});

test('stops immediately when serviceEnabled is false', () => {
  const res = evaluateSplashEvent(
    makeEvent(),
    [makeRule({})],
    makePolicy({ serviceEnabled: false }),
  );
  assert.equal(res.status, 'service_disabled');
  assert.equal(res.match, null);
});

test('enforces authorized app package scope strictly', () => {
  const res = evaluateSplashEvent(
    makeEvent({ packageName: 'com.unlisted.bank' }),
    [makeRule({ target: '全局应用', precision: 'fallback' })],
    makePolicy({ authorizedPackages: ['com.demo.news'], allowFallbackRules: true }),
  );
  assert.equal(res.status, 'scope_not_authorized');
  assert.equal(res.match, null);
});

test('blocks events outside the splash launch time window', () => {
  const res = evaluateSplashEvent(
    makeEvent({ elapsedSinceLaunchMs: 8000 }),
    [makeRule({})],
    makePolicy({ splashWindowMs: 5000 }),
  );
  assert.equal(res.status, 'outside_splash_window');
  assert.equal(res.match, null);
});

test('prioritizes exact rule with activity and id over generic fallback rule', () => {
  const fallbackRule = makeRule({
    id: 'fallback',
    name: '通用文本跳过（兜底）',
    target: '全局应用',
    expression: '[text^="跳过"][clickable=true]',
    precision: 'fallback',
    tested: true,
  });
  const exactRule = makeRule({
    id: 'exact',
    name: '新闻开屏精确规则',
    target: 'com.demo.news',
    activityIds: ['.ad.SplashActivity'],
    adScreenKeyword: '广告',
    expression: '[id="com.demo.news:id/btn_skip"][clickable=true]',
    precision: 'exact',
    tested: true,
  });

  const res = evaluateSplashEvent(
    makeEvent(),
    [fallbackRule, exactRule],
    makePolicy({ allowFallbackRules: true, executionMode: 'auto_skip' }),
  );
  assert.equal(res.status, 'auto_skip_ready');
  assert.equal(res.match?.rule.id, 'exact');
  assert.equal(res.match?.precision, 'exact');
});

test('blocks untested and fallback rules when safety guards are active', () => {
  const untested = makeRule({ id: 'u1', tested: false, precision: 'exact' });
  const fallback = makeRule({
    id: 'f1',
    target: '全局应用',
    expression: '[text^="跳过"][clickable=true]',
    precision: 'fallback',
    tested: true,
  });

  const res = evaluateSplashEvent(
    makeEvent(),
    [untested, fallback],
    makePolicy({ testedRulesOnly: true, allowFallbackRules: false }),
  );
  assert.equal(res.status, 'no_matching_rule');
  assert.equal(res.skippedUntestedCount, 1);
  assert.equal(res.skippedFallbackCount, 1);
});

test('returns awaiting_manual_confirm in manual confirmation mode', () => {
  const res = evaluateSplashEvent(
    makeEvent(),
    [makeRule({})],
    makePolicy({ executionMode: 'manual_confirm' }),
  );
  assert.equal(res.status, 'awaiting_manual_confirm');
  assert.ok(res.match);
  assert.equal(res.match?.matchedNode.id, 'com.demo.news:id/btn_skip');
});

test('throttles duplicate triggers via cooldown and maxTriggersPerLaunch', () => {
  const rule = makeRule({ id: 'cool', cooldownMs: 2000, maxTriggersPerLaunch: 1 });

  const cooldownRes = evaluateSplashEvent(
    makeEvent({ timestamp: 11_000 }),
    [rule],
    makePolicy({ executionMode: 'auto_skip' }),
    { lastTriggeredAtByRule: { cool: 10_000 }, launchTriggerCountByRule: {} },
  );
  assert.equal(cooldownRes.status, 'throttled');

  const maxRes = evaluateSplashEvent(
    makeEvent({ timestamp: 20_000 }),
    [rule],
    makePolicy({ executionMode: 'auto_skip' }),
    { lastTriggeredAtByRule: { cool: 10_000 }, launchTriggerCountByRule: { cool: 1 } },
  );
  assert.equal(maxRes.status, 'throttled');
});
