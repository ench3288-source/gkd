import type { DnsListEntry, LocalRule, RuleSubscription } from '../types/adblock.ts';

export type DnsMatchDecision = 'allow' | 'block' | 'pass';

export interface DnsMatchResult {
  decision: DnsMatchDecision;
  matchedRule: string | null;
  source: 'whitelist' | 'blacklist' | 'local-rule' | 'subscription' | 'none';
}

export interface CompiledDomainRule {
  pattern: string;
  isWildcard: boolean;
  label: string;
  source: 'whitelist' | 'blacklist' | 'local-rule' | 'subscription';
}

/**
 * Extracts a normalized domain pattern from plain domain, wildcard (*.example.com),
 * Adblock Plus (||example.com^), or hosts line (0.0.0.0 example.com).
 */
export function parseDomainRuleLine(rawLine: string): { pattern: string; isWildcard: boolean } | null {
  let line = rawLine.trim().toLowerCase();
  if (!line || line.startsWith('#') || line.startsWith('!') || line.startsWith('[')) {
    return null;
  }

  // Strip hosts prefix (e.g. "0.0.0.0 ads.example.com" or "127.0.0.1 ads.example.com")
  const hostsMatch = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1|::)\s+([^\s#]+)/);
  if (hostsMatch) {
    line = hostsMatch[1];
  }

  // Adblock whitelist exception not parsed here as block pattern
  if (line.startsWith('@@||')) {
    line = line.slice(4).replace(/\^.*$/, '');
    return normalizeCompiledPattern(line, true);
  }

  // Adblock rule ||domain.com^
  if (line.startsWith('||')) {
    line = line.slice(2).replace(/\^.*$/, '').replace(/\/.*$/, '');
    return normalizeCompiledPattern(line, true);
  }

  // URL or plain domain
  line = line.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\^.*$/, '');
  const isWildcard = line.startsWith('*.');
  if (isWildcard) {
    line = line.slice(2);
  }
  return normalizeCompiledPattern(line, isWildcard);
}

function normalizeCompiledPattern(
  candidate: string,
  isWildcard: boolean,
): { pattern: string; isWildcard: boolean } | null {
  const clean = candidate.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!clean || clean.length > 253 || !clean.includes('.')) return null;
  if (!/^[a-z0-9.-]+$/.test(clean)) return null;
  return { pattern: clean, isWildcard };
}

export function domainMatchesPattern(
  domain: string,
  pattern: string,
  isWildcard: boolean,
): boolean {
  const host = domain.trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (host === pattern) return true;
  if (isWildcard && host.endsWith(`.${pattern}`)) return true;
  return false;
}

export class DnsRuleEngine {
  private whitelistExact = new Map<string, CompiledDomainRule>();
  private whitelistWildcard = new Map<string, CompiledDomainRule>();
  private blacklistExact = new Map<string, CompiledDomainRule>();
  private blacklistWildcard = new Map<string, CompiledDomainRule>();

  constructor(
    blacklist: DnsListEntry[] = [],
    whitelist: DnsListEntry[] = [],
    localRules: LocalRule[] = [],
    subscriptions: RuleSubscription[] = [],
  ) {
    this.rebuild(blacklist, whitelist, localRules, subscriptions);
  }

  rebuild(
    blacklist: DnsListEntry[],
    whitelist: DnsListEntry[],
    localRules: LocalRule[],
    subscriptions: RuleSubscription[],
  ) {
    this.whitelistExact.clear();
    this.whitelistWildcard.clear();
    this.blacklistExact.clear();
    this.blacklistWildcard.clear();

    for (const entry of whitelist) {
      if (!entry.enabled) continue;
      const parsed = parseDomainRuleLine(entry.domain);
      if (!parsed) continue;
      const rule: CompiledDomainRule = {
        ...parsed,
        label: entry.note ? `白名单：${entry.domain}（${entry.note}）` : `DNS 白名单：${entry.domain}`,
        source: 'whitelist',
      };
      if (parsed.isWildcard) {
        this.whitelistWildcard.set(parsed.pattern, rule);
      } else {
        this.whitelistExact.set(parsed.pattern, rule);
      }
    }

    for (const entry of blacklist) {
      if (!entry.enabled) continue;
      const parsed = parseDomainRuleLine(entry.domain);
      if (!parsed) continue;
      const rule: CompiledDomainRule = {
        ...parsed,
        label: entry.note ? `黑名单：${entry.domain}（${entry.note}）` : `DNS 黑名单：${entry.domain}`,
        source: 'blacklist',
      };
      if (parsed.isWildcard) {
        this.blacklistWildcard.set(parsed.pattern, rule);
      } else {
        this.blacklistExact.set(parsed.pattern, rule);
      }
    }

    for (const local of localRules) {
      if (!local.enabled || local.type !== 'dns') continue;
      const parsed = parseDomainRuleLine(local.expression);
      if (!parsed) continue;
      const rule: CompiledDomainRule = {
        ...parsed,
        label: `本地规则：${local.name}`,
        source: 'local-rule',
      };
      if (parsed.isWildcard) {
        this.blacklistWildcard.set(parsed.pattern, rule);
      } else if (!this.blacklistExact.has(parsed.pattern)) {
        this.blacklistExact.set(parsed.pattern, rule);
      }
    }

    for (const sub of subscriptions) {
      if (!sub.enabled) continue;

      const explicitAllow = sub.dnsWhitelistDomains ?? [];
      const explicitBlock = sub.dnsDomains ?? [];

      if (explicitAllow.length > 0 || explicitBlock.length > 0) {
        for (const allowItem of explicitAllow) {
          const parsed = parseDomainRuleLine(allowItem);
          if (!parsed) continue;
          const rule: CompiledDomainRule = {
            ...parsed,
            label: `订阅放行：${sub.name}`,
            source: 'subscription',
          };
          if (parsed.isWildcard) {
            this.whitelistWildcard.set(parsed.pattern, rule);
          } else {
            this.whitelistExact.set(parsed.pattern, rule);
          }
        }

        for (const blockItem of explicitBlock) {
          const parsed = parseDomainRuleLine(blockItem);
          if (!parsed) continue;
          const rule: CompiledDomainRule = {
            ...parsed,
            label: `订阅规则：${sub.name}`,
            source: 'subscription',
          };
          if (parsed.isWildcard) {
            if (!this.blacklistWildcard.has(parsed.pattern)) {
              this.blacklistWildcard.set(parsed.pattern, rule);
            }
          } else if (!this.blacklistExact.has(parsed.pattern)) {
            this.blacklistExact.set(parsed.pattern, rule);
          }
        }
        continue;
      }

      // Backward compatibility fallback for legacy stored subscriptions with only rawPreview
      if (!sub.rawPreview) continue;
      const lines = sub.rawPreview.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('@@||')) {
          const parsed = parseDomainRuleLine(trimmed);
          if (!parsed) continue;
          const rule: CompiledDomainRule = {
            ...parsed,
            label: `订阅放行：${sub.name}`,
            source: 'subscription',
          };
          this.whitelistWildcard.set(parsed.pattern, rule);
          continue;
        }
        const parsed = parseDomainRuleLine(trimmed);
        if (!parsed) continue;
        const rule: CompiledDomainRule = {
          ...parsed,
          label: `订阅规则：${sub.name}`,
          source: 'subscription',
        };
        if (parsed.isWildcard) {
          if (!this.blacklistWildcard.has(parsed.pattern)) {
            this.blacklistWildcard.set(parsed.pattern, rule);
          }
        } else if (!this.blacklistExact.has(parsed.pattern)) {
          this.blacklistExact.set(parsed.pattern, rule);
        }
      }
    }
  }

  /**
   * Matches domain using O(labels) lookup with strict priority:
   * 1. Whitelist (exact -> suffix wildcard)
   * 2. Blacklist / local DNS rules / subscription rules (exact -> suffix wildcard)
   */
  match(domain: string): DnsMatchResult {
    const host = domain.trim().toLowerCase().replace(/\.+$/, '');
    if (!host) {
      return { decision: 'pass', matchedRule: null, source: 'none' };
    }

    // 1. Whitelist always takes highest priority
    const whiteHit = this.lookup(host, this.whitelistExact, this.whitelistWildcard);
    if (whiteHit) {
      return {
        decision: 'allow',
        matchedRule: whiteHit.label,
        source: whiteHit.source,
      };
    }

    // 2. Blacklist / local rules / subscriptions
    const blackHit = this.lookup(host, this.blacklistExact, this.blacklistWildcard);
    if (blackHit) {
      return {
        decision: 'block',
        matchedRule: blackHit.label,
        source: blackHit.source,
      };
    }

    return { decision: 'pass', matchedRule: null, source: 'none' };
  }

  private lookup(
    host: string,
    exactMap: Map<string, CompiledDomainRule>,
    wildcardMap: Map<string, CompiledDomainRule>,
  ): CompiledDomainRule | null {
    const exact = exactMap.get(host) ?? wildcardMap.get(host);
    if (exact) return exact;

    let dotIndex = host.indexOf('.');
    while (dotIndex !== -1) {
      const suffix = host.slice(dotIndex + 1);
      const wildcard = wildcardMap.get(suffix);
      if (wildcard) return wildcard;
      dotIndex = host.indexOf('.', dotIndex + 1);
    }
    return null;
  }

  getStats() {
    return {
      whitelistCount: this.whitelistExact.size + this.whitelistWildcard.size,
      blacklistCount: this.blacklistExact.size + this.blacklistWildcard.size,
    };
  }
}
