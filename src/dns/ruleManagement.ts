import JSON5 from 'json5';
import type {
  DnsListEntry,
  LocalRule,
  RuleSubscription,
  SubscriptionSnapshot,
} from '../types/adblock.ts';
import { domainMatchesPattern, parseDomainRuleLine } from './dnsRuleEngine.ts';

export interface ParsedRuleBundle {
  name: string;
  version: number | null;
  versionLabel: string | null;
  author: string | null;
  groupCount: number;
  ruleCount: number;
  dnsDomains: string[];
  dnsWhitelistDomains: string[];
  formatIssues: string[];
  rawPreview: string;
}

export interface RuleConflict {
  id: string;
  domain: string;
  whitelistRule: string;
  blacklistRule: string;
  kind: 'exact' | 'whitelist-overrides-wildcard' | 'blacklist-overrides-wildcard';
  resolution: string;
}

function parseVersionFields(rawVersion: unknown): {
  version: number | null;
  versionLabel: string | null;
} {
  if (typeof rawVersion === 'number' && Number.isFinite(rawVersion)) {
    return { version: rawVersion, versionLabel: `v${rawVersion}` };
  }
  if (typeof rawVersion === 'string' && rawVersion.trim()) {
    const trimmed = rawVersion.trim();
    const numeric = Number(trimmed.replace(/^v/i, ''));
    return {
      version: Number.isFinite(numeric) ? numeric : null,
      versionLabel: trimmed.startsWith('v') ? trimmed : `v${trimmed}`,
    };
  }
  return { version: null, versionLabel: null };
}

function collectDomainsFromArray(
  arr: unknown[],
  fieldLabel: string,
  target: Set<string>,
  issues: string[],
  maxIssues = 12,
) {
  arr.forEach((item, index) => {
    if (typeof item !== 'string') {
      if (issues.length < maxIssues) {
        issues.push(`${fieldLabel}[${index}] 不是字符串，已跳过`);
      }
      return;
    }
    const trimmed = item.trim();
    if (!trimmed) return;
    const parsed = parseDomainRuleLine(trimmed);
    if (!parsed) {
      if (issues.length < maxIssues) {
        issues.push(`${fieldLabel}[${index}] 域名格式无效：${trimmed}`);
      }
      return;
    }
    target.add(parsed.isWildcard ? `*.${parsed.pattern}` : parsed.pattern);
  });
}

/**
 * Strictly parses a rule subscription in any supported format:
 * 1. DNS JSON / JSON5 schema (`{ name, version, domains, blacklist, whitelist, dnsRules }`)
 * 2. GKD JSON / JSON5 schema (`{ name, version, globalGroups, apps }`)
 * 3. Plain text Adblock (`||domain^`, `@@||domain^`) or Hosts (`0.0.0.0 domain`) list
 *
 * Returns detailed `formatIssues` for invalid entries while preserving valid rules,
 * or returns `{ ok: false, error }` on fatal syntax/schema errors.
 */
export function parseRuleBundle(
  rawText: string,
  fallbackName = '未命名规则订阅',
): { ok: true; data: ParsedRuleBundle } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: '规则内容为空' };
  }

  const issues: string[] = [];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON5.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        error: `JSON/JSON5 语法错误：${err instanceof Error ? err.message : '无法解析'}`,
      };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: '规则 JSON 根节点必须为对象（{ ... }）' };
    }

    const obj = parsed as Record<string, unknown>;
    const name =
      typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : fallbackName;
    const { version, versionLabel } = parseVersionFields(obj.version);
    const author =
      typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim() : null;

    const dnsBlockSet = new Set<string>();
    const dnsAllowSet = new Set<string>();
    let groupCount = 0;
    let gkdRuleCount = 0;

    // 1. Custom DNS JSON fields
    if (Array.isArray(obj.domains)) {
      collectDomainsFromArray(obj.domains, 'domains', dnsBlockSet, issues);
    }
    if (Array.isArray(obj.dnsRules)) {
      collectDomainsFromArray(obj.dnsRules, 'dnsRules', dnsBlockSet, issues);
    }
    if (Array.isArray(obj.blacklist)) {
      collectDomainsFromArray(obj.blacklist, 'blacklist', dnsBlockSet, issues);
    }
    if (Array.isArray(obj.whitelist)) {
      collectDomainsFromArray(obj.whitelist, 'whitelist', dnsAllowSet, issues);
    }
    // Support structured `rules: [{ domain, action, type }]` format
    if (Array.isArray(obj.rules)) {
      obj.rules.forEach((entry, idx) => {
        if (typeof entry === 'string') {
          const isAllow = entry.trim().startsWith('@@||');
          const p = parseDomainRuleLine(entry);
          if (!p) {
            if (issues.length < 12) issues.push(`rules[${idx}] 格式无效：${entry}`);
            return;
          }
          const normalized = p.isWildcard ? `*.${p.pattern}` : p.pattern;
          if (isAllow) dnsAllowSet.add(normalized);
          else dnsBlockSet.add(normalized);
        } else if (entry && typeof entry === 'object') {
          const rec = entry as Record<string, unknown>;
          const domainStr =
            typeof rec.domain === 'string'
              ? rec.domain
              : typeof rec.pattern === 'string'
                ? rec.pattern
                : null;
          if (!domainStr) {
            if (issues.length < 12) issues.push(`rules[${idx}] 缺少 domain 或 pattern 字段`);
            return;
          }
          const p = parseDomainRuleLine(domainStr);
          if (!p) {
            if (issues.length < 12) issues.push(`rules[${idx}] 域名格式无效：${domainStr}`);
            return;
          }
          const normalized = p.isWildcard ? `*.${p.pattern}` : p.pattern;
          const action = typeof rec.action === 'string' ? rec.action.toLowerCase() : 'block';
          if (action === 'allow' || action === 'whitelist') dnsAllowSet.add(normalized);
          else dnsBlockSet.add(normalized);
        } else if (issues.length < 12) {
          issues.push(`rules[${idx}] 项类型无效`);
        }
      });
    }

    // 2. GKD RawSubscription schema fields
    if (Array.isArray(obj.globalGroups)) {
      groupCount += obj.globalGroups.length;
      for (const group of obj.globalGroups) {
        if (
          group &&
          typeof group === 'object' &&
          Array.isArray((group as Record<string, unknown>).rules)
        ) {
          gkdRuleCount += ((group as Record<string, unknown>).rules as unknown[]).length;
        }
      }
    }

    if (Array.isArray(obj.apps)) {
      for (const app of obj.apps) {
        if (!app || typeof app !== 'object') continue;
        const groups = (app as Record<string, unknown>).groups;
        if (!Array.isArray(groups)) continue;
        groupCount += groups.length;
        for (const group of groups) {
          if (
            group &&
            typeof group === 'object' &&
            Array.isArray((group as Record<string, unknown>).rules)
          ) {
            gkdRuleCount += ((group as Record<string, unknown>).rules as unknown[]).length;
          }
        }
      }
    }

    const totalDnsCount = dnsBlockSet.size + dnsAllowSet.size;
    const totalRules = totalDnsCount + (gkdRuleCount || groupCount);

    if (totalRules === 0) {
      return {
        ok: false,
        error:
          issues.length > 0
            ? `未解析到有效规则：${issues[0]}`
            : 'JSON 中未包含任何有效规则（需要 domains / blacklist / whitelist / rules / globalGroups / apps）',
      };
    }

    return {
      ok: true,
      data: {
        name,
        version,
        versionLabel,
        author,
        groupCount: groupCount || (totalDnsCount > 0 ? 1 : 0),
        ruleCount: totalRules,
        dnsDomains: Array.from(dnsBlockSet),
        dnsWhitelistDomains: Array.from(dnsAllowSet),
        formatIssues: issues,
        rawPreview: trimmed.slice(0, 600),
      },
    };
  }

  // 3. Plain text Adblock / AdGuard DNS Filter / OISD / Hosts list
  const dnsBlockSet = new Set<string>();
  const dnsAllowSet = new Set<string>();
  const lines = trimmed.split(/\r?\n/);
  let detectedTitle: string | null = null;
  let detectedVersion: number | null = null;
  let detectedVersionLabel: string | null = null;

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('[')) return;
    if (line.startsWith('!')) {
      const titleMatch = line.match(/^!\s*Title\s*:\s*(.+)$/i);
      if (titleMatch && !detectedTitle) {
        detectedTitle = titleMatch[1].trim();
      }
      const versionMatch = line.match(/^!\s*Version\s*:\s*(.+)$/i);
      if (versionMatch && !detectedVersionLabel) {
        const parsedVer = parseVersionFields(versionMatch[1].trim());
        detectedVersion = parsedVer.version;
        detectedVersionLabel = parsedVer.versionLabel;
      }
      return;
    }

    // Skip regex rules or cosmetic/element hiding rules that are not DNS domain rules
    if (line.startsWith('/') || line.includes('##') || line.includes('#@#')) return;

    const isAllow = line.startsWith('@@||');
    // Strip ABP modifiers after `$` only when evaluating the domain portion
    const cleanRuleLine = line.includes('$') ? line.slice(0, line.indexOf('$')) : line;
    const parsed = parseDomainRuleLine(cleanRuleLine);
    if (!parsed) {
      if (issues.length < 12) {
        issues.push(`第 ${idx + 1} 行格式无效：${line.slice(0, 60)}`);
      }
      return;
    }
    const normalized = parsed.isWildcard ? `*.${parsed.pattern}` : parsed.pattern;
    if (isAllow) dnsAllowSet.add(normalized);
    else dnsBlockSet.add(normalized);
  });

  const totalDnsCount = dnsBlockSet.size + dnsAllowSet.size;
  if (totalDnsCount === 0) {
    return {
      ok: false,
      error:
        issues.length > 0
          ? `未识别到有效域名规则：${issues[0]}`
          : '未在内容中识别到有效域名或 Adblock 规则',
    };
  }

  return {
    ok: true,
    data: {
      name: detectedTitle ?? fallbackName,
      version: detectedVersion,
      versionLabel: detectedVersionLabel,
      author: null,
      groupCount: 1,
      ruleCount: totalDnsCount,
      dnsDomains: Array.from(dnsBlockSet),
      dnsWhitelistDomains: Array.from(dnsAllowSet),
      formatIssues: issues,
      rawPreview: Array.from(dnsBlockSet).slice(0, 12).join('\n'),
    },
  };
}

/**
 * Atomic subscription update reducer:
 * Guarantees that if an update fails for ANY reason (network error, HTTP error,
 * or invalid JSON/rules), the previous valid snapshot is 100% preserved untouched.
 */
export function applySubscriptionUpdateSafely(
  existing: RuleSubscription,
  attempt:
    | { ok: true; data: ParsedRuleBundle; fetchedAt: number }
    | { ok: false; error: string; attemptedAt: number },
): RuleSubscription {
  if (!attempt.ok) {
    return {
      ...existing,
      lastAttemptAt: attempt.attemptedAt,
      lastError: attempt.error,
      preservedPreviousVersion: existing.lastUpdatedAt !== null,
    };
  }

  const backup: SubscriptionSnapshot | null =
    existing.lastUpdatedAt !== null
      ? {
          version: existing.version,
          versionLabel: existing.versionLabel ?? (existing.version !== null ? `v${existing.version}` : null),
          ruleCount: existing.ruleCount,
          groupCount: existing.groupCount,
          dnsDomains: existing.dnsDomains ?? [],
          dnsWhitelistDomains: existing.dnsWhitelistDomains ?? [],
          updatedAt: existing.lastUpdatedAt,
        }
      : existing.lastValidSnapshot ?? null;

  return {
    ...existing,
    name: attempt.data.name,
    version: attempt.data.version,
    versionLabel: attempt.data.versionLabel,
    author: attempt.data.author,
    ruleCount: attempt.data.ruleCount,
    groupCount: attempt.data.groupCount,
    dnsDomains: attempt.data.dnsDomains,
    dnsWhitelistDomains: attempt.data.dnsWhitelistDomains,
    formatIssues: attempt.data.formatIssues,
    rawPreview: attempt.data.rawPreview,
    lastUpdatedAt: attempt.fetchedAt,
    lastAttemptAt: attempt.fetchedAt,
    lastError: null,
    preservedPreviousVersion: false,
    lastValidSnapshot: backup,
  };
}

interface RuleEntryRef {
  pattern: string;
  isWildcard: boolean;
  label: string;
}

/**
 * Detects real conflicts between enabled whitelist entries and enabled blacklist /
 * local DNS / subscription DNS rules. Whitelist always takes precedence.
 */
export function detectRuleConflicts(
  blacklist: DnsListEntry[],
  whitelist: DnsListEntry[],
  localRules: LocalRule[],
  subscriptions: RuleSubscription[],
): RuleConflict[] {
  const allowRefs: RuleEntryRef[] = [];
  const blockRefs: RuleEntryRef[] = [];

  for (const entry of whitelist) {
    if (!entry.enabled) continue;
    const p = parseDomainRuleLine(entry.domain);
    if (p) allowRefs.push({ ...p, label: `白名单 (${entry.domain})` });
  }

  for (const entry of blacklist) {
    if (!entry.enabled) continue;
    const p = parseDomainRuleLine(entry.domain);
    if (p) blockRefs.push({ ...p, label: `黑名单 (${entry.domain})` });
  }

  for (const rule of localRules) {
    if (!rule.enabled || rule.type !== 'dns') continue;
    const p = parseDomainRuleLine(rule.expression);
    if (p) blockRefs.push({ ...p, label: `本地规则 (${rule.name})` });
  }

  for (const sub of subscriptions) {
    if (!sub.enabled) continue;
    for (const d of sub.dnsWhitelistDomains ?? []) {
      const p = parseDomainRuleLine(d);
      if (p) allowRefs.push({ ...p, label: `订阅放行 (${sub.name}: ${d})` });
    }
    for (const d of sub.dnsDomains ?? []) {
      const p = parseDomainRuleLine(d);
      if (p) blockRefs.push({ ...p, label: `订阅 (${sub.name}: ${d})` });
    }
  }

  const conflicts: RuleConflict[] = [];
  const seen = new Set<string>();

  for (const allow of allowRefs) {
    for (const block of blockRefs) {
      let kind: RuleConflict['kind'] | null = null;
      let domain = allow.pattern;

      if (allow.pattern === block.pattern && allow.isWildcard === block.isWildcard) {
        kind = 'exact';
      } else if (block.isWildcard && domainMatchesPattern(allow.pattern, block.pattern, true)) {
        kind = 'whitelist-overrides-wildcard';
        domain = allow.pattern;
      } else if (allow.isWildcard && domainMatchesPattern(block.pattern, allow.pattern, true)) {
        kind = 'blacklist-overrides-wildcard';
        domain = block.pattern;
      }

      if (!kind) continue;
      const key = `${domain}|${allow.label}|${block.label}`;
      if (seen.has(key)) continue;
      seen.add(key);

      conflicts.push({
        id: key,
        domain,
        whitelistRule: allow.label,
        blacklistRule: block.label,
        kind,
        resolution: '白名单优先放行',
      });
    }
  }

  return conflicts;
}
