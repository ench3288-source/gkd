import JSON5 from 'json5';
import type { FilterType } from '../types/adblock';
import { validateSplashSelector } from '../splash/splashEngine.ts';

export function isValidDomain(input: string): boolean {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed.length > 253) return false;
  // Allow wildcard prefix like *.example.com
  const normalized = trimmed.startsWith('*.') ? trimmed.slice(2) : trimmed;
  if (!normalized.includes('.')) return false;
  const domainRegex = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
  return domainRegex.test(normalized);
}

export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^\|\|/, '')
    .replace(/\^.*$/, '');
}

export function isValidUpstreamUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/.+/i.test(trimmed)) {
    try {
      new URL(trimmed);
      return true;
    } catch {
      return false;
    }
  }
  if (/^tls:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(trimmed)) return true;
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/.test(trimmed)) return true;
  return false;
}

export function validateRuleExpression(type: FilterType, expression: string): string | null {
  const trimmed = expression.trim();
  if (!trimmed) {
    return type === 'dns' ? '请输入域名匹配规则' : '请输入选择器表达式';
  }
  if (type === 'dns') {
    const cleaned = normalizeDomain(trimmed);
    if (!isValidDomain(cleaned)) {
      return '域名格式不正确，例如 ads.example.com 或 *.ads.example.com';
    }
    return null;
  }
  if (type === 'splash') {
    return validateSplashSelector(trimmed);
  }
  // Basic selector bracket/quote balance validation for popup rules
  let brackets = 0;
  let parens = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    const prev = i > 0 ? trimmed[i - 1] : '';
    if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '[') brackets += 1;
      else if (ch === ']') brackets -= 1;
      else if (ch === '(') parens += 1;
      else if (ch === ')') parens -= 1;
      if (brackets < 0) return '选择器语法错误：多余的右方括号 ]';
      if (parens < 0) return '选择器语法错误：多余的右圆括号 )';
    }
  }
  if (inSingle || inDouble) return '选择器语法错误：引号未闭合';
  if (brackets !== 0) return '选择器语法错误：方括号未闭合';
  if (parens !== 0) return '选择器语法错误：圆括号未闭合';
  return null;
}

export interface ParsedSubscriptionResult {
  name: string;
  version: number | null;
  author: string | null;
  ruleCount: number;
  groupCount: number;
  rawPreview: string;
}

export function parseSubscriptionContent(
  rawText: string,
  fallbackName = '未命名规则订阅',
): { ok: true; data: ParsedSubscriptionResult } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: '订阅内容为空' };
  }

  // Try parsing as GKD JSON/JSON5 subscription first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON5.parse(trimmed) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: '订阅 JSON 根节点必须为对象' };
      }
      const name =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : fallbackName;
      const version =
        typeof parsed.version === 'number' && Number.isFinite(parsed.version)
          ? parsed.version
          : null;
      const author =
        typeof parsed.author === 'string' && parsed.author.trim()
          ? parsed.author.trim()
          : null;

      let groupCount = 0;
      let ruleCount = 0;

      if (Array.isArray(parsed.globalGroups)) {
        groupCount += parsed.globalGroups.length;
        for (const group of parsed.globalGroups) {
          if (group && typeof group === 'object' && Array.isArray((group as Record<string, unknown>).rules)) {
            ruleCount += ((group as Record<string, unknown>).rules as unknown[]).length;
          }
        }
      }

      if (Array.isArray(parsed.apps)) {
        for (const app of parsed.apps) {
          if (!app || typeof app !== 'object') continue;
          const groups = (app as Record<string, unknown>).groups;
          if (!Array.isArray(groups)) continue;
          groupCount += groups.length;
          for (const group of groups) {
            if (group && typeof group === 'object' && Array.isArray((group as Record<string, unknown>).rules)) {
              ruleCount += ((group as Record<string, unknown>).rules as unknown[]).length;
            }
          }
        }
      }

      return {
        ok: true,
        data: {
          name,
          version,
          author,
          groupCount,
          ruleCount: ruleCount || groupCount,
          rawPreview: trimmed.slice(0, 600),
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: `JSON5 解析失败：${err instanceof Error ? err.message : '语法错误'}`,
      };
    }
  }

  // Fallback: parse as plain DNS / hosts / adblock filter list
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('!') && !line.startsWith('#') && !line.startsWith('['));

  if (lines.length === 0) {
    return { ok: false, error: '未在内容中识别到有效规则' };
  }

  return {
    ok: true,
    data: {
      name: fallbackName,
      version: null,
      author: null,
      groupCount: 1,
      ruleCount: lines.length,
      rawPreview: lines.slice(0, 12).join('\n'),
    },
  };
}

export function formatDateTime(timestamp: number | null): string {
  if (!timestamp) return '从未';
  const date = new Date(timestamp);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function formatShortTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function isToday(timestamp: number): boolean {
  const now = new Date();
  const date = new Date(timestamp);
  return (
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate()
  );
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getFilterTypeLabel(type: FilterType): string {
  switch (type) {
    case 'dns':
      return 'DNS 过滤';
    case 'splash':
      return '开屏广告';
    case 'popup':
      return '应用内弹窗';
  }
}
