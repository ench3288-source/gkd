import type {
  LocalRule,
  SplashExecutionMode,
  SplashPrecision,
  SplashScreenEvent,
  SplashUiNode,
} from '../types/adblock.ts';

/**
 * Safe, auditable splash-screen rule matcher inspired by GKD's selector concepts
 * (package/activity scoping, attribute predicates, exact-first priority, cooldowns)
 * without copying GKD's runtime codebase or rule libraries.
 *
 * Security & precision guarantees:
 * - Zero `eval` and zero arbitrary regex execution (no ReDoS risk).
 * - Strictly scoped to user-authorized Android package names.
 * - Prioritizes exact rules (package + activity + view id / exact text) over fallback rules.
 * - Supports mandatory `testedRulesOnly` and `manual_confirm` execution modes.
 */

export type SelectorOperator = '=' | '!=' | '^=' | '$=' | '*=' | '<' | '<=' | '>' | '>=';

export interface SelectorPredicate {
  field: string;
  operator: SelectorOperator;
  rawValue: string;
  value: string | number | boolean;
}

export interface ParsedSplashSelector {
  className: string | null;
  predicates: SelectorPredicate[];
  raw: string;
}

export interface SplashEnginePolicy {
  serviceEnabled: boolean;
  executionMode: SplashExecutionMode;
  authorizedPackages: string[];
  allowFallbackRules: boolean;
  testedRulesOnly: boolean;
  splashWindowMs: number;
  defaultCooldownMs: number;
}

export interface SplashRuleRuntimeTracker {
  lastTriggeredAtByRule: Record<string, number>;
  launchTriggerCountByRule: Record<string, number>;
}

export interface SplashMatchCandidate {
  rule: LocalRule;
  precision: SplashPrecision;
  specificityScore: number;
  matchedNode: SplashUiNode;
  nodeSummary: string;
  reason: string;
}

export type SplashEvaluationStatus =
  | 'service_disabled'
  | 'scope_not_authorized'
  | 'outside_splash_window'
  | 'no_matching_rule'
  | 'throttled'
  | 'awaiting_manual_confirm'
  | 'auto_skip_ready';

export interface SplashEvaluationResult {
  status: SplashEvaluationStatus;
  reason: string;
  match: SplashMatchCandidate | null;
  skippedUntestedCount: number;
  skippedFallbackCount: number;
  throttledRuleNames: string[];
}

const ALLOWED_FIELDS = new Set([
  'id',
  'text',
  'text.length',
  'desc',
  'desc.length',
  'className',
  'clickable',
  'enabled',
  'visibleToUser',
]);

const PACKAGE_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export function isValidAndroidPackageName(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 150) return false;
  return PACKAGE_NAME_REGEX.test(trimmed);
}

export function normalizeActivityId(packageName: string, activityId: string): string {
  const trimmed = activityId.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('.')) {
    return `${packageName.trim()}${trimmed}`;
  }
  return trimmed;
}

export function isActivityMatched(
  packageName: string,
  currentActivityId: string,
  ruleActivityIds?: string[],
): boolean {
  if (!ruleActivityIds || ruleActivityIds.length === 0) return true;
  const cleanedRuleIds = ruleActivityIds
    .map((id) => normalizeActivityId(packageName, id))
    .filter(Boolean);
  if (cleanedRuleIds.length === 0) return true;
  const normalizedCurrent = normalizeActivityId(packageName, currentActivityId);
  if (!normalizedCurrent) return false;
  return cleanedRuleIds.some((ruleAct) => ruleAct === normalizedCurrent);
}

export function parseSplashSelector(
  expression: string,
): { ok: true; selector: ParsedSplashSelector } | { ok: false; error: string } {
  const raw = expression.trim();
  if (!raw) {
    return { ok: false, error: '选择器表达式不能为空' };
  }
  if (raw.length > 512) {
    return { ok: false, error: '选择器长度超过安全上限（512 字符）' };
  }

  // Extract optional leading class name before first '['
  const firstBracket = raw.indexOf('[');
  let className: string | null = null;
  let rest = raw;

  if (firstBracket === -1) {
    return { ok: false, error: '缺少属性匹配条件，例如 [id="..."] 或 [text="跳过"]' };
  }
  if (firstBracket > 0) {
    const prefix = raw.slice(0, firstBracket).trim();
    if (!/^[A-Za-z0-9_.*]+$/.test(prefix)) {
      return { ok: false, error: `无效的控件类名：${prefix}` };
    }
    className = prefix === '*' ? null : prefix;
    rest = raw.slice(firstBracket);
  }

  const predicates: SelectorPredicate[] = [];
  let i = 0;

  while (i < rest.length) {
    while (i < rest.length && /\s/.test(rest[i])) i += 1;
    if (i >= rest.length) break;
    if (rest[i] !== '[') {
      return { ok: false, error: `选择器语法错误：位置 ${i} 预期出现 [` };
    }
    i += 1;

    // Parse inside [...] respecting quotes
    let inSingle = false;
    let inDouble = false;
    let end = -1;
    for (let j = i; j < rest.length; j += 1) {
      const ch = rest[j];
      const prev = j > i ? rest[j - 1] : '';
      if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
      else if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
      else if (ch === ']' && !inSingle && !inDouble) {
        end = j;
        break;
      }
    }
    if (inSingle || inDouble) {
      return { ok: false, error: '选择器语法错误：引号未闭合' };
    }
    if (end === -1) {
      return { ok: false, error: '选择器语法错误：方括号未闭合' };
    }

    const body = rest.slice(i, end).trim();
    i = end + 1;
    if (!body) {
      return { ok: false, error: '选择器语法错误：存在空的 [] 条件' };
    }

    // Match field, operator, and value
    const opMatch = /^([a-zA-Z0-9_.]+)\s*(!=|\^=|\$=|\*=|<=|>=|=|<|>)\s*(.+)$/.exec(body);
    if (!opMatch) {
      return { ok: false, error: `无法解析条件 [${body}]，支持 = != ^= $= *= < <= > >=` };
    }

    const field = opMatch[1].trim();
    const operator = opMatch[2] as SelectorOperator;
    const rawValue = opMatch[3].trim();

    if (!ALLOWED_FIELDS.has(field)) {
      return { ok: false, error: `不支持的属性字段：${field}` };
    }

    let value: string | number | boolean;
    if (
      (rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'") && rawValue.length >= 2)
    ) {
      value = rawValue.slice(1, -1).replace(/\\(["'])/g, '$1');
    } else if (rawValue === 'true') {
      value = true;
    } else if (rawValue === 'false') {
      value = false;
    } else if (/^-?\d+(\.\d+)?$/.test(rawValue)) {
      value = Number(rawValue);
    } else {
      return {
        ok: false,
        error: `属性 ${field} 的值 ${rawValue} 必须用引号包裹，或为布尔/数字常量`,
      };
    }

    predicates.push({ field, operator, rawValue, value });
  }

  if (predicates.length === 0) {
    return { ok: false, error: '选择器至少需要包含一个属性条件' };
  }

  return {
    ok: true,
    selector: {
      className,
      predicates,
      raw,
    },
  };
}

export function validateSplashSelector(expression: string): string | null {
  const parsed = parseSplashSelector(expression);
  return parsed.ok ? null : parsed.error;
}

function getNodeFieldValue(node: SplashUiNode, field: string): string | number | boolean | undefined {
  switch (field) {
    case 'id':
      return node.id ?? '';
    case 'text':
      return node.text ?? '';
    case 'text.length':
      return (node.text ?? '').length;
    case 'desc':
      return node.desc ?? '';
    case 'desc.length':
      return (node.desc ?? '').length;
    case 'className':
      return node.className ?? '';
    case 'clickable':
      return Boolean(node.clickable);
    case 'enabled':
      return node.enabled ?? true;
    case 'visibleToUser':
      return node.visibleToUser ?? true;
    default:
      return undefined;
  }
}

function matchesPredicate(node: SplashUiNode, pred: SelectorPredicate): boolean {
  const actual = getNodeFieldValue(node, pred.field);
  if (actual === undefined) return false;

  if (typeof pred.value === 'number' || pred.operator === '<' || pred.operator === '<=' || pred.operator === '>' || pred.operator === '>=') {
    const actualNum = typeof actual === 'number' ? actual : Number(actual);
    const targetNum = typeof pred.value === 'number' ? pred.value : Number(pred.value);
    if (!Number.isFinite(actualNum) || !Number.isFinite(targetNum)) return false;
    switch (pred.operator) {
      case '=':
        return actualNum === targetNum;
      case '!=':
        return actualNum !== targetNum;
      case '<':
        return actualNum < targetNum;
      case '<=':
        return actualNum <= targetNum;
      case '>':
        return actualNum > targetNum;
      case '>=':
        return actualNum >= targetNum;
      default:
        return false;
    }
  }

  if (typeof pred.value === 'boolean') {
    const actualBool = Boolean(actual);
    if (pred.operator === '=') return actualBool === pred.value;
    if (pred.operator === '!=') return actualBool !== pred.value;
    return false;
  }

  const actualStr = String(actual);
  const targetStr = String(pred.value);
  switch (pred.operator) {
    case '=':
      return actualStr === targetStr;
    case '!=':
      return actualStr !== targetStr;
    case '^=':
      return actualStr.startsWith(targetStr);
    case '$=':
      return actualStr.endsWith(targetStr);
    case '*=':
      return actualStr.includes(targetStr);
    default:
      return false;
  }
}

export function nodeMatchesSelector(node: SplashUiNode, selector: ParsedSplashSelector): boolean {
  if (node.enabled === false || node.visibleToUser === false) return false;
  if (selector.className) {
    const cls = node.className ?? '';
    if (cls !== selector.className && !cls.endsWith(`.${selector.className}`)) {
      return false;
    }
  }
  return selector.predicates.every((pred) => matchesPredicate(node, pred));
}

export function resolveRulePrecision(rule: LocalRule): SplashPrecision {
  if (rule.precision === 'exact' || rule.precision === 'fallback') {
    return rule.precision;
  }
  const hasPackage = isValidAndroidPackageName(rule.target);
  const hasActivity = Boolean(rule.activityIds && rule.activityIds.length > 0);
  const hasExactId = /\[id\s*=/.test(rule.expression);
  return hasPackage && (hasActivity || hasExactId) ? 'exact' : 'fallback';
}

export function computeSpecificityScore(rule: LocalRule, selector: ParsedSplashSelector): number {
  let score = 0;
  const precision = resolveRulePrecision(rule);
  if (precision === 'exact') score += 100;
  if (isValidAndroidPackageName(rule.target)) score += 50;
  if (rule.activityIds && rule.activityIds.length > 0) score += 40;
  if (rule.adScreenKeyword?.trim()) score += 20;
  if (selector.className) score += 10;
  for (const pred of selector.predicates) {
    if (pred.field === 'id' && pred.operator === '=') score += 35;
    else if (pred.field === 'text' && pred.operator === '=') score += 20;
    else if (pred.field === 'desc' && pred.operator === '=') score += 20;
    else score += 5;
  }
  return score;
}

export function formatNodeSummary(node: SplashUiNode): string {
  const parts: string[] = [];
  if (node.id) parts.push(`id=${node.id}`);
  if (node.text) parts.push(`text="${node.text}"`);
  if (node.desc) parts.push(`desc="${node.desc}"`);
  if (node.className) parts.push(node.className.split('.').pop() || node.className);
  if (node.bounds) {
    parts.push(
      `bounds=[${node.bounds.left},${node.bounds.top},${node.bounds.right},${node.bounds.bottom}]`,
    );
  }
  return parts.join(' · ') || '未命名节点';
}

function screenContainsKeyword(nodes: SplashUiNode[], keyword: string): boolean {
  const trimmed = keyword.trim();
  if (!trimmed) return true;
  return nodes.some(
    (node) =>
      (node.visibleToUser ?? true) &&
      ((node.text ?? '').includes(trimmed) || (node.desc ?? '').includes(trimmed)),
  );
}

/**
 * Evaluates a single accessibility screen event against active splash rules.
 * Always prioritizes exact rules over fallback rules, enforces authorized package
 * scoping, splash launch window, tested-only guard, and cooldown/max-trigger throttling.
 */
export function evaluateSplashEvent(
  event: SplashScreenEvent,
  rules: LocalRule[],
  policy: SplashEnginePolicy,
  tracker: SplashRuleRuntimeTracker = {
    lastTriggeredAtByRule: {},
    launchTriggerCountByRule: {},
  },
): SplashEvaluationResult {
  if (!policy.serviceEnabled) {
    return {
      status: 'service_disabled',
      reason: '开屏广告识别服务已关闭',
      match: null,
      skippedUntestedCount: 0,
      skippedFallbackCount: 0,
      throttledRuleNames: [],
    };
  }

  const pkg = event.packageName.trim();
  if (!policy.authorizedPackages.includes(pkg)) {
    return {
      status: 'scope_not_authorized',
      reason: `应用 ${pkg || '（空包名）'} 不在用户授权监测范围内，已忽略界面事件`,
      match: null,
      skippedUntestedCount: 0,
      skippedFallbackCount: 0,
      throttledRuleNames: [],
    };
  }

  if (event.elapsedSinceLaunchMs > policy.splashWindowMs) {
    return {
      status: 'outside_splash_window',
      reason: `已超出开屏识别时间窗（${event.elapsedSinceLaunchMs}ms > ${policy.splashWindowMs}ms），避免误触正常页面`,
      match: null,
      skippedUntestedCount: 0,
      skippedFallbackCount: 0,
      throttledRuleNames: [],
    };
  }

  let skippedUntestedCount = 0;
  let skippedFallbackCount = 0;
  const throttledRuleNames: string[] = [];
  const candidates: SplashMatchCandidate[] = [];

  for (const rule of rules) {
    if (!rule.enabled || rule.type !== 'splash') continue;

    // Package scoping check (exact target package or global wildcard/label)
    const isGlobalRule =
      !rule.target.trim() || rule.target.trim() === '全局应用' || rule.target.trim() === '*';
    if (!isGlobalRule && rule.target.trim() !== pkg) continue;

    // Activity scoping check (known ad screen)
    if (!isActivityMatched(pkg, event.activityId, rule.activityIds)) continue;

    // Optional ad marker keyword confirmation on the screen
    if (rule.adScreenKeyword && !screenContainsKeyword(event.nodes, rule.adScreenKeyword)) {
      continue;
    }

    const precision = resolveRulePrecision(rule);
    if (precision === 'fallback' && !policy.allowFallbackRules) {
      skippedFallbackCount += 1;
      continue;
    }
    if (policy.testedRulesOnly && !rule.tested) {
      skippedUntestedCount += 1;
      continue;
    }

    const parsed = parseSplashSelector(rule.expression);
    if (!parsed.ok) continue;

    const matchedNode = event.nodes.find((node) => nodeMatchesSelector(node, parsed.selector));
    if (!matchedNode) continue;

    // Throttling / cooldown checks
    const cooldownMs = rule.cooldownMs ?? policy.defaultCooldownMs;
    const lastTs = tracker.lastTriggeredAtByRule[rule.id];
    if (lastTs !== undefined && event.timestamp - lastTs < cooldownMs) {
      throttledRuleNames.push(rule.name);
      continue;
    }

    const maxTriggers = rule.maxTriggersPerLaunch ?? 1;
    const count = tracker.launchTriggerCountByRule[rule.id] ?? 0;
    if (count >= maxTriggers) {
      throttledRuleNames.push(rule.name);
      continue;
    }

    const specificityScore = computeSpecificityScore(rule, parsed.selector);
    const reasonParts = [
      precision === 'exact' ? '精确规则匹配' : '兜底规则匹配',
      rule.activityIds && rule.activityIds.length > 0 ? '已限定广告 Activity' : '未限定 Activity',
      rule.adScreenKeyword ? `含广告标识「${rule.adScreenKeyword}」` : null,
      rule.tested ? '已通过测试' : '未测试规则',
    ].filter(Boolean);

    candidates.push({
      rule,
      precision,
      specificityScore,
      matchedNode,
      nodeSummary: formatNodeSummary(matchedNode),
      reason: reasonParts.join(' · '),
    });
  }

  if (candidates.length === 0) {
    if (throttledRuleNames.length > 0) {
      return {
        status: 'throttled',
        reason: `命中规则 ${throttledRuleNames.join('、')}，但处于冷却期内或已达本次启动触发上限`,
        match: null,
        skippedUntestedCount,
        skippedFallbackCount,
        throttledRuleNames,
      };
    }

    const notes: string[] = [];
    if (skippedFallbackCount > 0) {
      notes.push(`已跳过 ${skippedFallbackCount} 条未启用的兜底规则`);
    }
    if (skippedUntestedCount > 0) {
      notes.push(`已跳过 ${skippedUntestedCount} 条未测试规则`);
    }
    return {
      status: 'no_matching_rule',
      reason:
        notes.length > 0
          ? `未命中可执行规则（${notes.join('，')}）`
          : '当前界面未命中任何已知开屏广告规则',
      match: null,
      skippedUntestedCount,
      skippedFallbackCount,
      throttledRuleNames,
    };
  }

  // Strictly prioritize exact rules & highest specificity score
  candidates.sort((a, b) => {
    if (a.precision !== b.precision) {
      return a.precision === 'exact' ? -1 : 1;
    }
    return b.specificityScore - a.specificityScore;
  });

  const best = candidates[0];
  if (policy.executionMode === 'manual_confirm') {
    return {
      status: 'awaiting_manual_confirm',
      reason: `已识别已知广告界面并匹配关闭按钮，等待用户手动确认（${best.rule.name}）`,
      match: best,
      skippedUntestedCount,
      skippedFallbackCount,
      throttledRuleNames,
    };
  }

  return {
    status: 'auto_skip_ready',
    reason: `精确优先级已选中规则「${best.rule.name}」（权重 ${best.specificityScore}），可执行跳过`,
    match: best,
    skippedUntestedCount,
    skippedFallbackCount,
    throttledRuleNames,
  };
}
