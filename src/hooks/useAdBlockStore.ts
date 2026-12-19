import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type AdBlockStoreState,
  type AppSettings,
  DEFAULT_SETTINGS,
  DNS_UPSTREAM_PRESETS,
  type DnsListEntry,
  type FilterType,
  INITIAL_STORE_STATE,
  type LocalRule,
  type PendingSplashConfirmation,
  type RuleSubscription,
  type SplashPrecision,
  type SplashScreenEvent,
} from '../types/adblock';
import {
  generateId,
  isToday,
  normalizeDomain,
} from '../utils/validators';
import { DnsRuleEngine } from '../dns/dnsRuleEngine';
import {
  applySubscriptionUpdateSafely,
  detectRuleConflicts,
  parseRuleBundle,
} from '../dns/ruleManagement';
import { executeDnsQuery, type DnsQueryOutcome } from '../dns/dnsClient';
import type { DnsBlockMode, DnsRecordType, DnsTransport } from '../dns/dnsCodec';
import {
  evaluateSplashEvent,
  isValidAndroidPackageName,
  resolveRulePrecision,
  type SplashEvaluationResult,
} from '../splash/splashEngine';
import {
  buildFilteringAlerts,
  buildModuleHealth,
  buildRealStatsReport,
  formatLogsAsCsv,
  type NetworkRuntimeState,
} from '../core/protectionCoordinator';

const STORAGE_KEY = 'all_in_one_ad_blocker_state_v1';

function loadInitialState(): AdBlockStoreState {
  if (typeof window === 'undefined') return INITIAL_STORE_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STORE_STATE;
    const parsed = JSON.parse(raw) as Partial<AdBlockStoreState>;
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
      dnsBlacklist: Array.isArray(parsed.dnsBlacklist) ? parsed.dnsBlacklist : [],
      dnsWhitelist: Array.isArray(parsed.dnsWhitelist) ? parsed.dnsWhitelist : [],
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      localRules: Array.isArray(parsed.localRules) ? parsed.localRules : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return INITIAL_STORE_STATE;
  }
}

export function useAdBlockStore() {
  const [state, setState] = useState<AdBlockStoreState>(loadInitialState);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' | 'warning' } | null>(null);
  const [pendingSplash, setPendingSplash] = useState<PendingSplashConfirmation | null>(null);
  const [networkState, setNetworkState] = useState<NetworkRuntimeState>(() => ({
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    lastChangedAt: null,
    recoveryCount: 0,
    lastRecoveredAt: null,
  }));
  const [lastHealthCheckAt, setLastHealthCheckAt] = useState<number>(() => Date.now());

  const showToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' = 'info') => {
      setToast({ message, tone });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Persist to localStorage (mirrors DataStore + Room persistence)
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Large lists like OISD Big may exceed browser localStorage (~5MB) quota;
      // rules remain active in memory for this session.
      setToast({
        message: '规则体积超过浏览器本地存储上限，当前会话仍生效，原生端 Room 数据库无此限制',
        tone: 'warning',
      });
    }
  }, [state]);

  // Apply theme mode to <html> element
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const mode = state.settings.themeMode;
      const shouldBeDark =
        mode === 'dark' ||
        (mode === 'system' &&
          window.matchMedia &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', shouldBeDark);
    };
    apply();

    if (state.settings.themeMode === 'system' && window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, [state.settings.themeMode]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => {
      const nextSettings = {
        ...prev.settings,
        ...patch,
      };
      return {
        ...prev,
        settings: nextSettings,
      };
    });
    if (patch.splashAdEnabled === false || patch.masterEnabled === false) {
      setPendingSplash(null);
    }
  }, []);

  // DNS Blacklist / Whitelist CRUD
  const addDnsEntry = useCallback(
    (listType: 'blacklist' | 'whitelist', domain: string, note: string) => {
      const cleanDomain = normalizeDomain(domain);
      const key = listType === 'blacklist' ? 'dnsBlacklist' : 'dnsWhitelist';
      let duplicate = false;
      setState((prev) => {
        if (prev[key].some((item) => item.domain === cleanDomain)) {
          duplicate = true;
          return prev;
        }
        const entry: DnsListEntry = {
          id: generateId(),
          domain: cleanDomain,
          note: note.trim(),
          enabled: true,
          createdAt: Date.now(),
        };
        return {
          ...prev,
          [key]: [entry, ...prev[key]],
        };
      });
      if (duplicate) {
        showToast('该域名已存在于列表中', 'warning');
        return false;
      }
      showToast(
        listType === 'blacklist' ? '已添加到 DNS 黑名单' : '已添加到 DNS 白名单',
        'success',
      );
      return true;
    },
    [showToast],
  );

  const toggleDnsEntry = useCallback((listType: 'blacklist' | 'whitelist', id: string) => {
    const key = listType === 'blacklist' ? 'dnsBlacklist' : 'dnsWhitelist';
    setState((prev) => ({
      ...prev,
      [key]: prev[key].map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item,
      ),
    }));
  }, []);

  const removeDnsEntry = useCallback(
    (listType: 'blacklist' | 'whitelist', id: string) => {
      const key = listType === 'blacklist' ? 'dnsBlacklist' : 'dnsWhitelist';
      setState((prev) => ({
        ...prev,
        [key]: prev[key].filter((item) => item.id !== id),
      }));
      showToast('已删除域名条目', 'info');
    },
    [showToast],
  );

  // Local Rules CRUD
  const addLocalRule = useCallback(
    (input: {
      name: string;
      type: FilterType;
      target: string;
      expression: string;
      description: string;
      activityIds?: string[];
      adScreenKeyword?: string;
      precision?: SplashPrecision;
      tested?: boolean;
      cooldownMs?: number;
      maxTriggersPerLaunch?: number;
    }) => {
      const now = Date.now();
      const rule: LocalRule = {
        id: generateId(),
        name: input.name.trim(),
        type: input.type,
        target: input.target.trim(),
        expression: input.expression.trim(),
        description: input.description.trim(),
        enabled: true,
        createdAt: now,
        updatedAt: now,
        activityIds: input.activityIds?.map((s) => s.trim()).filter(Boolean),
        adScreenKeyword: input.adScreenKeyword?.trim() || undefined,
        precision: input.type === 'splash' ? input.precision : undefined,
        tested: input.type === 'splash' ? Boolean(input.tested) : undefined,
        lastTestedAt: input.tested ? now : null,
        cooldownMs: input.cooldownMs,
        maxTriggersPerLaunch: input.maxTriggersPerLaunch,
      };
      setState((prev) => ({
        ...prev,
        localRules: [rule, ...prev.localRules],
      }));
      showToast('本地规则已保存', 'success');
    },
    [showToast],
  );

  const updateLocalRule = useCallback(
    (
      id: string,
      input: {
        name: string;
        type: FilterType;
        target: string;
        expression: string;
        description: string;
        activityIds?: string[];
        adScreenKeyword?: string;
        precision?: SplashPrecision;
        tested?: boolean;
        cooldownMs?: number;
        maxTriggersPerLaunch?: number;
      },
    ) => {
      setState((prev) => ({
        ...prev,
        localRules: prev.localRules.map((rule) =>
          rule.id === id
            ? {
                ...rule,
                name: input.name.trim(),
                type: input.type,
                target: input.target.trim(),
                expression: input.expression.trim(),
                description: input.description.trim(),
                activityIds: input.activityIds?.map((s) => s.trim()).filter(Boolean),
                adScreenKeyword: input.adScreenKeyword?.trim() || undefined,
                precision: input.type === 'splash' ? input.precision : undefined,
                // Reset tested flag when selector/activity changes unless explicitly passed
                tested:
                  input.type === 'splash'
                    ? input.tested ??
                      (rule.expression === input.expression.trim() &&
                      rule.target === input.target.trim()
                        ? rule.tested
                        : false)
                    : undefined,
                cooldownMs: input.cooldownMs ?? rule.cooldownMs,
                maxTriggersPerLaunch: input.maxTriggersPerLaunch ?? rule.maxTriggersPerLaunch,
                updatedAt: Date.now(),
              }
            : rule,
        ),
      }));
      showToast('本地规则已更新', 'success');
    },
    [showToast],
  );

  const markRuleTested = useCallback(
    (id: string, tested = true) => {
      const now = Date.now();
      setState((prev) => ({
        ...prev,
        localRules: prev.localRules.map((rule) =>
          rule.id === id
            ? { ...rule, tested, lastTestedAt: tested ? now : null, updatedAt: now }
            : rule,
        ),
      }));
      showToast(tested ? '已标记为已测试规则' : '已取消已测试标记', 'info');
    },
    [showToast],
  );

  // Authorized Accessibility Package Scope CRUD
  const addAuthorizedPackage = useCallback(
    (pkg: string): { ok: boolean; error?: string } => {
      const clean = pkg.trim();
      if (!isValidAndroidPackageName(clean)) {
        return { ok: false, error: '包名格式不正确，例如 com.example.app' };
      }
      if (state.settings.splashAuthorizedPackages.includes(clean)) {
        return { ok: false, error: '该应用包名已在授权范围内' };
      }
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          splashAuthorizedPackages: [clean, ...prev.settings.splashAuthorizedPackages],
        },
      }));
      showToast(`已授权监测应用 ${clean}`, 'success');
      return { ok: true };
    },
    [state.settings.splashAuthorizedPackages, showToast],
  );

  const removeAuthorizedPackage = useCallback(
    (pkg: string) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          splashAuthorizedPackages: prev.settings.splashAuthorizedPackages.filter((p) => p !== pkg),
        },
      }));
      setPendingSplash((prev) => (prev && prev.packageName === pkg ? null : prev));
      showToast(`已移出授权范围：${pkg}`, 'info');
    },
    [showToast],
  );

  const stopSplashServiceImmediately = useCallback(() => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        splashAdEnabled: false,
      },
    }));
    setPendingSplash(null);
    showToast('已立即关闭开屏广告识别服务并清空待确认队列', 'warning');
  }, [showToast]);

  const evaluateSplashVerificationEvent = useCallback(
    (event: SplashScreenEvent, allowUntestedInTest = false): SplashEvaluationResult => {
      const res = evaluateSplashEvent(event, state.localRules, {
        serviceEnabled: state.settings.splashAdEnabled,
        executionMode: state.settings.splashMode,
        authorizedPackages: state.settings.splashAuthorizedPackages,
        allowFallbackRules: state.settings.splashAllowFallbackRules,
        testedRulesOnly: allowUntestedInTest ? false : state.settings.splashTestedRulesOnly,
        splashWindowMs: state.settings.splashWindowMs,
        defaultCooldownMs: state.settings.splashCooldownMs,
      });

      if (res.status === 'awaiting_manual_confirm' && res.match) {
        const pending: PendingSplashConfirmation = {
          id: generateId(),
          ruleId: res.match.rule.id,
          ruleName: res.match.rule.name,
          precision: res.match.precision,
          specificityScore: res.match.specificityScore,
          packageName: event.packageName,
          activityId: event.activityId,
          matchedSelector: res.match.rule.expression,
          matchedNode: res.match.matchedNode,
          nodeSummary: res.match.nodeSummary,
          reason: res.match.reason,
          verificationOnly: true,
          timestamp: event.timestamp,
        };
        setPendingSplash(pending);
        showToast('命中开屏广告规则，请在「待手动确认」中决定是否跳过', 'info');
      } else if (res.status === 'auto_skip_ready' && res.match) {
        setPendingSplash(null);
        const now = Date.now();
        setState((prev) => ({
          ...prev,
          localRules: prev.localRules.map((r) =>
            r.id === res.match!.rule.id ? { ...r, tested: true, lastTestedAt: now } : r,
          ),
          logs: [
            {
              id: generateId(),
              domain: event.packageName,
              appId: event.packageName,
              activityId: event.activityId,
              ruleName: res.match!.rule.name,
              filterType: 'splash',
              action: 'skipped',
              precision: res.match!.precision,
              executionMode: 'auto_skip',
              nodeSummary: res.match!.nodeSummary,
              outcomeDetail: `自动跳过决策（规则验证）· ${res.match!.reason}`,
              verificationOnly: true,
              timestamp: now,
            },
            ...prev.logs.slice(0, 499),
          ],
        }));
        showToast(`已执行识别验证：命中「${res.match.rule.name}」并记录日志`, 'success');
      } else {
        setPendingSplash(null);
        setState((prev) => ({
          ...prev,
          logs: [
            {
              id: generateId(),
              domain: event.packageName || '（未知应用）',
              appId: event.packageName,
              activityId: event.activityId,
              ruleName: '未执行跳过',
              filterType: 'splash',
              action: 'allowed',
              executionMode: state.settings.splashMode,
              outcomeDetail: `${res.reason}（规则验证）`,
              verificationOnly: true,
              timestamp: Date.now(),
            },
            ...prev.logs.slice(0, 499),
          ],
        }));
        showToast(res.reason, 'warning');
      }

      return res;
    },
    [state.localRules, state.settings, showToast],
  );

  const confirmPendingSplash = useCallback(() => {
    if (!pendingSplash) return;
    const now = Date.now();
    setState((prev) => ({
      ...prev,
      localRules: prev.localRules.map((r) =>
        r.id === pendingSplash.ruleId ? { ...r, tested: true, lastTestedAt: now } : r,
      ),
      logs: [
        {
          id: generateId(),
          domain: pendingSplash.packageName,
          appId: pendingSplash.packageName,
          activityId: pendingSplash.activityId,
          ruleName: pendingSplash.ruleName,
          filterType: 'splash',
          action: 'skipped',
          precision: pendingSplash.precision,
          executionMode: 'manual_confirm',
          nodeSummary: pendingSplash.nodeSummary,
          outcomeDetail: '用户手动确认跳过（规则验证）· 已标记规则为已测试',
          verificationOnly: pendingSplash.verificationOnly,
          timestamp: now,
        },
        ...prev.logs.slice(0, 499),
      ],
    }));
    setPendingSplash(null);
    showToast('已确认跳过并记录执行日志，规则已标记为已测试', 'success');
  }, [pendingSplash, showToast]);

  const dismissPendingSplash = useCallback(() => {
    if (!pendingSplash) return;
    const now = Date.now();
    setState((prev) => ({
      ...prev,
      logs: [
        {
          id: generateId(),
          domain: pendingSplash.packageName,
          appId: pendingSplash.packageName,
          activityId: pendingSplash.activityId,
          ruleName: pendingSplash.ruleName,
          filterType: 'splash',
          action: 'allowed',
          precision: pendingSplash.precision,
          executionMode: 'manual_confirm',
          nodeSummary: pendingSplash.nodeSummary,
          outcomeDetail: '用户手动忽略本次匹配（未执行点击）',
          verificationOnly: pendingSplash.verificationOnly,
          timestamp: now,
        },
        ...prev.logs.slice(0, 499),
      ],
    }));
    setPendingSplash(null);
    showToast('已忽略本次匹配并记录日志', 'info');
  }, [pendingSplash, showToast]);

  const toggleLocalRule = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      localRules: prev.localRules.map((rule) =>
        rule.id === id ? { ...rule, enabled: !rule.enabled, updatedAt: Date.now() } : rule,
      ),
    }));
  }, []);

  const deleteLocalRule = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        localRules: prev.localRules.filter((rule) => rule.id !== id),
      }));
      showToast('已删除本地规则', 'info');
    },
    [showToast],
  );

  // Rule Subscriptions CRUD & Update
  const addRemoteSubscription = useCallback(
    async (url: string, customName?: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmedUrl = url.trim();
      if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
        return { ok: false, error: '请输入有效的 http:// 或 https:// 订阅地址' };
      }

      const existing = state.subscriptions.some((s) => s.url === trimmedUrl);
      if (existing) {
        return { ok: false, error: '该订阅地址已存在' };
      }

      const now = Date.now();
      let name = customName?.trim() || trimmedUrl.split('/').pop() || '远程规则订阅';
      let version: number | null = null;
      let versionLabel: string | null = null;
      let author: string | null = null;
      let ruleCount = 0;
      let groupCount = 0;
      let lastUpdatedAt: number | null = null;
      let lastError: string | null = null;
      let rawPreview: string | undefined;
      let dnsDomains: string[] = [];
      let dnsWhitelistDomains: string[] = [];
      let formatIssues: string[] = [];

      try {
        const res = await fetch(trimmedUrl);
        if (!res.ok) {
          lastError = `拉取失败（HTTP ${res.status}），已保存订阅地址以便后续重试`;
        } else {
          const text = await res.text();
          const parsed = parseRuleBundle(text, name);
          if (parsed.ok) {
            name = customName?.trim() || parsed.data.name;
            version = parsed.data.version;
            versionLabel = parsed.data.versionLabel;
            author = parsed.data.author;
            ruleCount = parsed.data.ruleCount;
            groupCount = parsed.data.groupCount;
            dnsDomains = parsed.data.dnsDomains;
            dnsWhitelistDomains = parsed.data.dnsWhitelistDomains;
            formatIssues = parsed.data.formatIssues;
            rawPreview = parsed.data.rawPreview;
            lastUpdatedAt = now;
          } else {
            lastError = parsed.error;
          }
        }
      } catch {
        lastError = '浏览器跨域或网络限制，暂无法直接拉取内容；已记录订阅源';
      }

      const sub: RuleSubscription = {
        id: generateId(),
        name,
        url: trimmedUrl,
        version,
        versionLabel,
        author,
        ruleCount,
        groupCount,
        enabled: true,
        lastUpdatedAt,
        lastAttemptAt: now,
        lastError,
        sourceType: 'remote',
        rawPreview,
        dnsDomains,
        dnsWhitelistDomains,
        formatIssues,
        preservedPreviousVersion: false,
        lastValidSnapshot: null,
      };

      setState((prev) => ({
        ...prev,
        subscriptions: [sub, ...prev.subscriptions],
      }));

      showToast(
        lastError ? '订阅已保存，暂未拉取到规则内容' : `订阅添加成功（${ruleCount} 条规则）`,
        lastError ? 'warning' : 'success',
      );
      return { ok: true };
    },
    [state.subscriptions, showToast],
  );

  const importSubscriptionContent = useCallback(
    (
      rawText: string,
      customName?: string,
      sourceLabel = 'local://imported',
    ): { ok: boolean; error?: string; issueCount?: number } => {
      const parsed = parseRuleBundle(rawText, customName?.trim() || '导入的规则订阅');
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }

      const now = Date.now();
      const sub: RuleSubscription = {
        id: generateId(),
        name: customName?.trim() || parsed.data.name,
        url: sourceLabel,
        version: parsed.data.version,
        versionLabel: parsed.data.versionLabel,
        author: parsed.data.author,
        ruleCount: parsed.data.ruleCount,
        groupCount: parsed.data.groupCount,
        enabled: true,
        lastUpdatedAt: now,
        lastAttemptAt: now,
        lastError: null,
        sourceType: 'imported',
        rawPreview: parsed.data.rawPreview,
        dnsDomains: parsed.data.dnsDomains,
        dnsWhitelistDomains: parsed.data.dnsWhitelistDomains,
        formatIssues: parsed.data.formatIssues,
        preservedPreviousVersion: false,
        lastValidSnapshot: null,
      };

      setState((prev) => ({
        ...prev,
        subscriptions: [sub, ...prev.subscriptions],
      }));

      const issueCount = parsed.data.formatIssues.length;
      showToast(
        issueCount > 0
          ? `已导入「${sub.name}」，有效规则 ${sub.ruleCount} 条（忽略 ${issueCount} 条格式异常）`
          : `已导入订阅「${sub.name}」，共 ${sub.ruleCount} 条规则`,
        issueCount > 0 ? 'warning' : 'success',
      );
      return { ok: true, issueCount };
    },
    [showToast],
  );

  const toggleSubscription = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((sub) =>
        sub.id === id ? { ...sub, enabled: !sub.enabled } : sub,
      ),
    }));
  }, []);

  const deleteSubscription = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.filter((sub) => sub.id !== id),
      }));
      showToast('已删除规则订阅', 'info');
    },
    [showToast],
  );

  const refreshSubscription = useCallback(
    async (id: string, silent = false) => {
      const target = state.subscriptions.find((s) => s.id === id);
      if (!target) return;
      const attemptedAt = Date.now();

      if (target.sourceType === 'imported') {
        setState((prev) => ({
          ...prev,
          subscriptions: prev.subscriptions.map((sub) =>
            sub.id === id
              ? { ...sub, lastAttemptAt: attemptedAt, lastError: null }
              : sub,
          ),
        }));
        if (!silent) showToast('已重新校验本地导入订阅', 'success');
        return;
      }

      try {
        const res = await fetch(target.url);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        const parsed = parseRuleBundle(text, target.name);
        if (!parsed.ok) {
          setState((prev) => ({
            ...prev,
            subscriptions: prev.subscriptions.map((sub) =>
              sub.id === id
                ? applySubscriptionUpdateSafely(sub, {
                    ok: false,
                    error: `${parsed.error}（已保留上一有效版本）`,
                    attemptedAt,
                  })
                : sub,
            ),
          }));
          if (!silent) showToast(`${parsed.error}，已保留上一有效版本`, 'warning');
          return;
        }
        setState((prev) => ({
          ...prev,
          subscriptions: prev.subscriptions.map((sub) =>
            sub.id === id
              ? applySubscriptionUpdateSafely(sub, {
                  ok: true,
                  data: parsed.data,
                  fetchedAt: attemptedAt,
                })
              : sub,
          ),
        }));
        if (!silent) {
          const verText = parsed.data.versionLabel ? ` (${parsed.data.versionLabel})` : '';
          showToast(`订阅「${target.name}」已更新${verText}`, 'success');
        }
      } catch (err) {
        const reason =
          err instanceof Error && err.message.startsWith('HTTP ')
            ? `拉取失败（${err.message}），已保留上一有效版本`
            : '浏览器跨域或网络限制，暂无法更新远程订阅；已保留上一有效版本';
        setState((prev) => ({
          ...prev,
          subscriptions: prev.subscriptions.map((sub) =>
            sub.id === id
              ? applySubscriptionUpdateSafely(sub, {
                  ok: false,
                  error: reason,
                  attemptedAt,
                })
              : sub,
          ),
        }));
        if (!silent) showToast(reason, 'warning');
      }
    },
    [state.subscriptions, showToast],
  );

  const refreshAllSubscriptions = useCallback(
    async (silent = false) => {
      const remoteSubs = state.subscriptions.filter((s) => s.enabled && s.sourceType === 'remote');
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          lastAutoUpdateCheckAt: Date.now(),
        },
      }));
      if (remoteSubs.length === 0) {
        if (!silent) showToast('没有可更新的启用远程订阅', 'info');
        return;
      }
      for (const sub of remoteSubs) {
        await refreshSubscription(sub.id, true);
      }
      if (!silent) {
        showToast(`已完成 ${remoteSubs.length} 个远程订阅的更新检查`, 'info');
      }
    },
    [state.subscriptions, refreshSubscription, showToast],
  );

  // Automatic subscription update scheduler
  useEffect(() => {
    if (!state.settings.autoUpdateSubscriptions) return;
    const hours = state.settings.autoUpdateIntervalHours || 24;
    const intervalMs = hours * 60 * 60 * 1000;

    const checkAndUpdate = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const last = state.settings.lastAutoUpdateCheckAt ?? 0;
      if (Date.now() - last >= intervalMs) {
        void refreshAllSubscriptions(true);
      }
    };

    checkAndUpdate();
    const timer = window.setInterval(checkAndUpdate, 60_000);
    return () => window.clearInterval(timer);
  }, [
    state.settings.autoUpdateSubscriptions,
    state.settings.autoUpdateIntervalHours,
    state.settings.lastAutoUpdateCheckAt,
    refreshAllSubscriptions,
  ]);

  // Network disconnect & auto-recovery listener
  useEffect(() => {
    const handleOnline = () => {
      const now = Date.now();
      setNetworkState((prev) => ({
        online: true,
        lastChangedAt: now,
        recoveryCount: prev.online ? prev.recoveryCount : prev.recoveryCount + 1,
        lastRecoveredAt: prev.online ? prev.lastRecoveredAt : now,
      }));
      setLastHealthCheckAt(now);
      showToast('网络已恢复，保护状态与规则检查已自动续接', 'success');
      if (state.settings.autoUpdateSubscriptions) {
        const hours = state.settings.autoUpdateIntervalHours || 24;
        const overdue = now - (state.settings.lastAutoUpdateCheckAt ?? 0) >= hours * 3_600_000;
        if (overdue) {
          void refreshAllSubscriptions(true);
        }
      }
    };

    const handleOffline = () => {
      setNetworkState((prev) => ({
        ...prev,
        online: false,
        lastChangedAt: Date.now(),
      }));
      setLastHealthCheckAt(Date.now());
      showToast('检测到网络断开，已进入等待恢复状态', 'warning');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [
    state.settings.autoUpdateSubscriptions,
    state.settings.autoUpdateIntervalHours,
    state.settings.lastAutoUpdateCheckAt,
    refreshAllSubscriptions,
    showToast,
  ]);

  // One-tap unified enable / disable across all three modules
  const toggleAllProtection = useCallback(
    (enabled: boolean) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          masterEnabled: enabled,
          dnsFilterEnabled: enabled,
          splashAdEnabled: enabled,
        },
      }));
      if (!enabled) {
        setPendingSplash(null);
        showToast('已一键关闭全部保护模块并清空待确认队列', 'info');
      } else {
        showToast('已一键开启 DNS 过滤与开屏广告辅助（原生系统权限需在 Android 端授权）', 'success');
      }
      setLastHealthCheckAt(Date.now());
    },
    [showToast],
  );

  const runHealthCheck = useCallback(() => {
    const now = Date.now();
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    setNetworkState((prev) => ({
      ...prev,
      online,
      lastChangedAt: prev.online === online ? prev.lastChangedAt : now,
    }));
    setLastHealthCheckAt(now);
    showToast(online ? '已完成三大模块运行状态检测' : '检测完成：当前处于离线状态', online ? 'success' : 'warning');
  }, [showToast]);

  const exportLogsCsv = useCallback(() => {
    if (state.logs.length === 0) {
      showToast('暂无可导出的日志记录', 'warning');
      return;
    }
    const csv = formatLogsAsCsv(state.logs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adblocker-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出统计报表 CSV 文件', 'success');
  }, [state.logs, showToast]);

  const clearLogs = useCallback(() => {
    setState((prev) => ({
      ...prev,
      logs: [],
    }));
    showToast('已清空拦截日志', 'info');
  }, [showToast]);

  const resetAllData = useCallback(() => {
    setState(INITIAL_STORE_STATE);
    window.localStorage.removeItem(STORAGE_KEY);
    showToast('已重置全部本地配置与数据', 'info');
  }, [showToast]);

  const exportBackup = useCallback(() => {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adblocker-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出本地配置文件', 'success');
  }, [state, showToast]);

  const dnsRuleEngine = useMemo(
    () =>
      new DnsRuleEngine(
        state.dnsBlacklist,
        state.dnsWhitelist,
        state.localRules,
        state.subscriptions,
      ),
    [state.dnsBlacklist, state.dnsWhitelist, state.localRules, state.subscriptions],
  );

  const runDnsQuery = useCallback(
    async (params: {
      domain: string;
      recordType: DnsRecordType;
      transport: DnsTransport;
      blockMode: DnsBlockMode;
      timeoutMs?: number;
      recordLog?: boolean;
    }): Promise<DnsQueryOutcome> => {
      const outcome = await executeDnsQuery({
        domain: params.domain,
        recordType: params.recordType,
        transport: params.transport,
        blockMode: params.blockMode,
        upstreamId: state.settings.dnsUpstreamId,
        customUpstream: state.settings.customDnsUpstream,
        timeoutMs: params.timeoutMs,
        engine: dnsRuleEngine,
      });

      if (params.recordLog !== false) {
        const ruleName =
          outcome.matchResult.matchedRule ??
          (outcome.error ? '上游转发失败' : `放行至 ${outcome.upstreamUsed ?? '上游 DNS'}`);
        setState((prev) => ({
          ...prev,
          logs: [
            {
              id: generateId(),
              domain: `${outcome.domain} (${outcome.recordType}/${outcome.transport})`,
              ruleName,
              filterType: 'dns',
              action: outcome.action,
              timestamp: outcome.timestamp,
            },
            ...prev.logs.slice(0, 499),
          ],
        }));
      }

      if (outcome.action === 'blocked') {
        showToast(`已拦截 ${outcome.domain}（${outcome.matchResult.source}）`, 'success');
      } else if (outcome.error) {
        showToast(outcome.error, 'warning');
      } else {
        showToast(`已放行 ${outcome.domain}（${outcome.latencyMs}ms）`, 'info');
      }

      return outcome;
    },
    [dnsRuleEngine, state.settings.dnsUpstreamId, state.settings.customDnsUpstream, showToast],
  );

  // Derived real statistics (strictly matched with real non-verification logs)
  const stats = useMemo(() => {
    const blockedLogs = state.logs.filter(
      (l) => !l.verificationOnly && (l.action === 'blocked' || l.action === 'skipped'),
    );
    const todayBlocked = blockedLogs.filter((l) => isToday(l.timestamp)).length;
    const totalBlocked = blockedLogs.length;

    const dnsLogs = state.logs.filter((l) => l.filterType === 'dns' && !l.verificationOnly);
    const dnsBlocked = dnsLogs.filter((l) => l.action === 'blocked').length;
    const dnsAllowed = dnsLogs.filter((l) => l.action === 'allowed').length;

    const splashLogs = state.logs.filter((l) => l.filterType === 'splash');
    const splashSkippedReal = splashLogs.filter(
      (l) => !l.verificationOnly && l.action === 'skipped',
    ).length;

    const localSplashRules = state.localRules.filter((r) => r.type === 'splash');
    const localSplashRuleCount = localSplashRules.length;
    const enabledSplashRuleCount = localSplashRules.filter((r) => r.enabled).length;
    const exactSplashRuleCount = localSplashRules.filter(
      (r) => resolveRulePrecision(r) === 'exact',
    ).length;
    const testedSplashRuleCount = localSplashRules.filter((r) => r.tested).length;
    const subscriptionRuleCount = state.subscriptions
      .filter((s) => s.enabled)
      .reduce((acc, sub) => acc + sub.ruleCount, 0);
    const totalActiveRules =
      state.localRules.filter((r) => r.enabled).length + subscriptionRuleCount;

    const activePreset =
      DNS_UPSTREAM_PRESETS.find((p) => p.id === state.settings.dnsUpstreamId) ??
      DNS_UPSTREAM_PRESETS[0];
    const currentUpstreamDisplay =
      activePreset.id === 'custom'
        ? state.settings.customDnsUpstream.trim() || '未配置自定义上游'
        : `${activePreset.name} (${activePreset.protocol})`;
    const currentUpstreamEndpoint =
      activePreset.id === 'custom'
        ? state.settings.customDnsUpstream.trim() || '—'
        : activePreset.endpoint;

    const compiledRuleStats = dnsRuleEngine.getStats();

    return {
      todayBlocked,
      totalBlocked,
      dnsTotalQueries: dnsLogs.length,
      dnsBlocked,
      dnsAllowed,
      splashLogs,
      splashSkippedReal,
      localSplashRuleCount,
      enabledSplashRuleCount,
      exactSplashRuleCount,
      testedSplashRuleCount,
      subscriptionRuleCount,
      totalActiveRules,
      currentUpstreamDisplay,
      currentUpstreamEndpoint,
      activePreset,
      compiledRuleStats,
    };
  }, [state, dnsRuleEngine]);

  const ruleConflicts = useMemo(
    () =>
      detectRuleConflicts(
        state.dnsBlacklist,
        state.dnsWhitelist,
        state.localRules,
        state.subscriptions,
      ),
    [state.dnsBlacklist, state.dnsWhitelist, state.localRules, state.subscriptions],
  );

  const moduleHealth = useMemo(
    () => buildModuleHealth(state, ruleConflicts, networkState),
    [state, ruleConflicts, networkState],
  );

  const filteringAlerts = useMemo(
    () => buildFilteringAlerts(state, ruleConflicts, networkState),
    [state, ruleConflicts, networkState],
  );

  const realStatsReport = useMemo(() => buildRealStatsReport(state.logs), [state.logs]);

  return {
    state,
    stats,
    pendingSplash,
    ruleConflicts,
    networkState,
    lastHealthCheckAt,
    moduleHealth,
    filteringAlerts,
    realStatsReport,
    toast,
    dismissToast: () => setToast(null),
    showToast,
    updateSettings,
    toggleAllProtection,
    runHealthCheck,
    exportLogsCsv,
    addDnsEntry,
    toggleDnsEntry,
    removeDnsEntry,
    addLocalRule,
    updateLocalRule,
    toggleLocalRule,
    deleteLocalRule,
    markRuleTested,
    addAuthorizedPackage,
    removeAuthorizedPackage,
    stopSplashServiceImmediately,
    evaluateSplashVerificationEvent,
    confirmPendingSplash,
    dismissPendingSplash,
    addRemoteSubscription,
    importSubscriptionContent,
    toggleSubscription,
    deleteSubscription,
    refreshSubscription,
    refreshAllSubscriptions,
    runDnsQuery,
    clearLogs,
    resetAllData,
    exportBackup,
  };
}
