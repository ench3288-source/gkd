import type { RuleConflict } from '../dns/ruleManagement.ts';
import type {
  AdBlockStoreState,
  AppTab,
  InterceptionLog,
} from '../types/adblock.ts';
import { isValidUpstreamUrl } from '../utils/validators.ts';
import { resolveRulePrecision } from '../splash/splashEngine.ts';

export type HealthSeverity = 'ok' | 'warning' | 'stopped' | 'error';

export interface ModuleHealthStatus {
  id: 'dns' | 'splash' | 'rules' | 'network';
  label: string;
  severity: HealthSeverity;
  statusText: string;
  detail: string;
  targetTab: AppTab;
}

export interface FilteringAlert {
  id: string;
  severity: 'warning' | 'error' | 'info';
  title: string;
  description: string;
  actionLabel: string;
  targetTab: AppTab;
}

export interface NetworkRuntimeState {
  online: boolean;
  lastChangedAt: number | null;
  recoveryCount: number;
  lastRecoveredAt: number | null;
}

export interface DailyReportBucket {
  dateKey: string; // YYYY-MM-DD
  label: string; // MM/DD
  dnsBlocked: number;
  dnsAllowed: number;
  splashSkipped: number;
}

export interface RealStatsReport {
  todayRealBlocked: number;
  totalRealBlocked: number;
  totalDnsQueries: number;
  totalDnsBlocked: number;
  totalDnsAllowed: number;
  totalSplashSkipped: number;
  verificationRunsCount: number;
  blockRatePercent: number;
  dailyBuckets: DailyReportBucket[];
  topTargets: Array<{ target: string; count: number; filterType: InterceptionLog['filterType'] }>;
}

function getDateKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildModuleHealth(
  state: AdBlockStoreState,
  ruleConflicts: RuleConflict[],
  network: NetworkRuntimeState,
): ModuleHealthStatus[] {
  const { settings, subscriptions, localRules, dnsBlacklist, dnsWhitelist } = state;

  // 1. DNS module health
  const customUpstreamInvalid =
    settings.dnsUpstreamId === 'custom' &&
    !isValidUpstreamUrl(settings.customDnsUpstream);
  const dnsRuleCount =
    dnsBlacklist.filter((e) => e.enabled).length +
    dnsWhitelist.filter((e) => e.enabled).length +
    localRules.filter((r) => r.enabled && r.type === 'dns').length +
    subscriptions
      .filter((s) => s.enabled)
      .reduce((acc, s) => acc + (s.dnsDomains?.length ?? 0), 0);

  let dnsHealth: ModuleHealthStatus;
  if (!settings.masterEnabled || !settings.dnsFilterEnabled) {
    dnsHealth = {
      id: 'dns',
      label: 'DNS 网络过滤',
      severity: 'stopped',
      statusText: '已停用',
      detail: `已配置 DNS 规则 ${dnsRuleCount} 条`,
      targetTab: 'network',
    };
  } else if (customUpstreamInvalid) {
    dnsHealth = {
      id: 'dns',
      label: 'DNS 网络过滤',
      severity: 'error',
      statusText: '上游配置异常',
      detail: '自定义上游地址无效，无法转发正常域名',
      targetTab: 'network',
    };
  } else if (!network.online) {
    dnsHealth = {
      id: 'dns',
      label: 'DNS 网络过滤',
      severity: 'warning',
      statusText: '等待网络恢复',
      detail: '当前处于离线状态，恢复联网后将自动续接',
      targetTab: 'network',
    };
  } else {
    dnsHealth = {
      id: 'dns',
      label: 'DNS 网络过滤',
      severity: 'ok',
      statusText: '引擎就绪',
      detail: `已加载 ${dnsRuleCount} 条有效 DNS 规则（系统 VPN 需原生端授权）`,
      targetTab: 'network',
    };
  }

  // 2. Splash ad module health
  const splashRules = localRules.filter((r) => r.enabled && r.type === 'splash');
  const testedSplashRules = splashRules.filter((r) => r.tested);
  const exactSplashRules = splashRules.filter((r) => resolveRulePrecision(r) === 'exact');
  let splashHealth: ModuleHealthStatus;
  if (!settings.masterEnabled || !settings.splashAdEnabled) {
    splashHealth = {
      id: 'splash',
      label: '开屏广告辅助',
      severity: 'stopped',
      statusText: '已停用',
      detail: `本地启用规则 ${splashRules.length} 条`,
      targetTab: 'splash',
    };
  } else if (settings.splashAuthorizedPackages.length === 0) {
    splashHealth = {
      id: 'splash',
      label: '开屏广告辅助',
      severity: 'warning',
      statusText: '未配置授权范围',
      detail: '请添加允许监测的应用包名，服务才会处理界面事件',
      targetTab: 'splash',
    };
  } else if (settings.splashTestedRulesOnly && testedSplashRules.length === 0) {
    splashHealth = {
      id: 'splash',
      label: '开屏广告辅助',
      severity: 'warning',
      statusText: '无已测试规则',
      detail: '已开启「仅执行已测试规则」，请先在验证台测试规则',
      targetTab: 'splash',
    };
  } else {
    splashHealth = {
      id: 'splash',
      label: '开屏广告辅助',
      severity: 'ok',
      statusText: settings.splashMode === 'manual_confirm' ? '手动确认就绪' : '自动跳过就绪',
      detail: `授权 ${settings.splashAuthorizedPackages.length} 个应用 · 精确规则 ${exactSplashRules.length} 条`,
      targetTab: 'splash',
    };
  }

  // 3. Rule management health
  const enabledSubs = subscriptions.filter((s) => s.enabled);
  const failedSubs = enabledSubs.filter((s) => Boolean(s.lastError));
  const totalRules =
    localRules.filter((r) => r.enabled).length +
    enabledSubs.reduce((acc, s) => acc + s.ruleCount, 0);

  let rulesHealth: ModuleHealthStatus;
  if (failedSubs.length > 0) {
    rulesHealth = {
      id: 'rules',
      label: '广告规则管理',
      severity: 'warning',
      statusText: `${failedSubs.length} 个订阅异常`,
      detail: '更新失败的订阅已保留上一有效版本',
      targetTab: 'rules',
    };
  } else if (ruleConflicts.length > 0) {
    rulesHealth = {
      id: 'rules',
      label: '广告规则管理',
      severity: 'warning',
      statusText: `${ruleConflicts.length} 处规则冲突`,
      detail: '白名单优先级高于普通黑名单，建议查看冲突明细',
      targetTab: 'rules',
    };
  } else if (totalRules === 0) {
    rulesHealth = {
      id: 'rules',
      label: '广告规则管理',
      severity: 'warning',
      statusText: '暂无启用规则',
      detail: '可一键添加 AdGuard / OISD 规则库或本地规则',
      targetTab: 'rules',
    };
  } else {
    rulesHealth = {
      id: 'rules',
      label: '广告规则管理',
      severity: 'ok',
      statusText: settings.autoUpdateSubscriptions ? '自动更新已开启' : '手动维护',
      detail: `当前生效规则 ${totalRules} 条 · 启用订阅 ${enabledSubs.length} 个`,
      targetTab: 'rules',
    };
  }

  // 4. Network connectivity health
  const networkHealth: ModuleHealthStatus = network.online
    ? {
        id: 'network',
        label: '网络与恢复状态',
        severity: 'ok',
        statusText: '网络正常',
        detail:
          network.recoveryCount > 0
            ? `已自动完成 ${network.recoveryCount} 次断网重连恢复`
            : '持续监听网络切换与断线恢复事件',
        targetTab: 'settings',
      }
    : {
        id: 'network',
        label: '网络与恢复状态',
        severity: 'error',
        statusText: '网络已断开',
        detail: '恢复联网后将自动重建状态并检查逾期订阅',
        targetTab: 'settings',
      };

  return [dnsHealth, splashHealth, rulesHealth, networkHealth];
}

export function buildFilteringAlerts(
  state: AdBlockStoreState,
  ruleConflicts: RuleConflict[],
  network: NetworkRuntimeState,
): FilteringAlert[] {
  const alerts: FilteringAlert[] = [];
  const { settings, subscriptions, logs } = state;

  if (!network.online) {
    alerts.push({
      id: 'network-offline',
      severity: 'error',
      title: '当前网络已断开',
      description: '远程 DNS 解析与规则订阅更新已暂停；联网恢复后将自动继续。',
      actionLabel: '查看网络状态',
      targetTab: 'network',
    });
  }

  if (
    settings.masterEnabled &&
    settings.dnsFilterEnabled &&
    settings.dnsUpstreamId === 'custom' &&
    !isValidUpstreamUrl(settings.customDnsUpstream)
  ) {
    alerts.push({
      id: 'dns-upstream-invalid',
      severity: 'error',
      title: '自定义 DNS 上游地址无效',
      description: '请填写正确的 DoH/DoT/IP 上游地址，避免正常域名无法解析。',
      actionLabel: '前往修改',
      targetTab: 'network',
    });
  }

  const recentDnsError = logs.find(
    (l) => l.filterType === 'dns' && !l.verificationOnly && l.ruleName === '上游转发失败',
  );
  if (recentDnsError) {
    alerts.push({
      id: 'dns-upstream-error',
      severity: 'warning',
      title: '检测到 DNS 上游转发异常',
      description: `最近失败请求：${recentDnsError.domain}，请检查上游可达性或切换公共 DoH 节点。`,
      actionLabel: '排查上游',
      targetTab: 'network',
    });
  }

  const failedSubs = subscriptions.filter((s) => s.enabled && s.lastError);
  if (failedSubs.length > 0) {
    alerts.push({
      id: 'subscription-errors',
      severity: 'warning',
      title: `${failedSubs.length} 个规则订阅更新失败`,
      description: `受影响订阅：${failedSubs.map((s) => s.name).slice(0, 2).join('、')}（已保留上一有效版本）。`,
      actionLabel: '前往规则中心',
      targetTab: 'rules',
    });
  }

  if (ruleConflicts.length > 0) {
    alerts.push({
      id: 'rule-conflicts',
      severity: 'info',
      title: `检测到 ${ruleConflicts.length} 处黑白名单冲突`,
      description: '系统已按「白名单优先」原则放行冲突域名，建议确认是否符合预期。',
      actionLabel: '查看冲突',
      targetTab: 'rules',
    });
  }

  if (
    settings.masterEnabled &&
    settings.splashAdEnabled &&
    settings.splashAuthorizedPackages.length === 0
  ) {
    alerts.push({
      id: 'splash-no-scope',
      severity: 'warning',
      title: '开屏广告未配置授权应用范围',
      description: '出于隐私保护，授权列表为空时服务会忽略所有应用的界面事件。',
      actionLabel: '去配置范围',
      targetTab: 'splash',
    });
  }

  return alerts;
}

export function buildRealStatsReport(
  logs: InterceptionLog[],
  nowMs = Date.now(),
): RealStatsReport {
  const realLogs = logs.filter((l) => !l.verificationOnly);
  const verificationRunsCount = logs.length - realLogs.length;

  const todayKey = getDateKey(nowMs);
  const dailyMap = new Map<string, DailyReportBucket>();
  const dailyBuckets: DailyReportBucket[] = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayTs = nowMs - offset * 24 * 60 * 60 * 1000;
    const d = new Date(dayTs);
    const key = getDateKey(dayTs);
    const bucket: DailyReportBucket = {
      dateKey: key,
      label: `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`,
      dnsBlocked: 0,
      dnsAllowed: 0,
      splashSkipped: 0,
    };
    dailyMap.set(key, bucket);
    dailyBuckets.push(bucket);
  }

  let todayRealBlocked = 0;
  let totalRealBlocked = 0;
  let totalDnsQueries = 0;
  let totalDnsBlocked = 0;
  let totalDnsAllowed = 0;
  let totalSplashSkipped = 0;
  const targetCounter = new Map<
    string,
    { count: number; filterType: InterceptionLog['filterType'] }
  >();

  for (const log of realLogs) {
    const dayKey = getDateKey(log.timestamp);
    const bucket = dailyMap.get(dayKey);

    if (log.filterType === 'dns') {
      totalDnsQueries += 1;
      if (log.action === 'blocked') {
        totalDnsBlocked += 1;
        totalRealBlocked += 1;
        if (dayKey === todayKey) todayRealBlocked += 1;
        if (bucket) bucket.dnsBlocked += 1;
      } else if (log.action === 'allowed') {
        totalDnsAllowed += 1;
        if (bucket) bucket.dnsAllowed += 1;
      }
    } else if (log.filterType === 'splash' && log.action === 'skipped') {
      totalSplashSkipped += 1;
      totalRealBlocked += 1;
      if (dayKey === todayKey) todayRealBlocked += 1;
      if (bucket) bucket.splashSkipped += 1;
    } else if (log.action === 'blocked' || log.action === 'skipped') {
      totalRealBlocked += 1;
      if (dayKey === todayKey) todayRealBlocked += 1;
    }

    if (log.action === 'blocked' || log.action === 'skipped') {
      const key = log.appId || log.domain;
      const existing = targetCounter.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        targetCounter.set(key, { count: 1, filterType: log.filterType });
      }
    }
  }

  const totalActionable = totalRealBlocked + totalDnsAllowed;
  const blockRatePercent =
    totalActionable > 0 ? Math.round((totalRealBlocked / totalActionable) * 1000) / 10 : 0;

  const topTargets = Array.from(targetCounter.entries())
    .map(([target, meta]) => ({ target, count: meta.count, filterType: meta.filterType }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    todayRealBlocked,
    totalRealBlocked,
    totalDnsQueries,
    totalDnsBlocked,
    totalDnsAllowed,
    totalSplashSkipped,
    verificationRunsCount,
    blockRatePercent,
    dailyBuckets,
    topTargets,
  };
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function formatLogsAsCsv(logs: InterceptionLog[]): string {
  const header = ['时间', '类型', '来源', '目标/域名', '命中规则', '动作', '详情'].join(',');
  const rows = logs.map((log) => {
    const dt = new Date(log.timestamp).toISOString();
    const typeLabel =
      log.filterType === 'dns'
        ? 'DNS 过滤'
        : log.filterType === 'splash'
          ? '开屏广告'
          : '应用内弹窗';
    const sourceLabel = log.verificationOnly ? '规则验证' : '真实拦截';
    const actionLabel =
      log.action === 'blocked' ? '已拦截' : log.action === 'skipped' ? '已跳过' : '已放行';
    return [
      escapeCsvCell(dt),
      escapeCsvCell(typeLabel),
      escapeCsvCell(sourceLabel),
      escapeCsvCell(log.domain),
      escapeCsvCell(log.ruleName),
      escapeCsvCell(actionLabel),
      escapeCsvCell(log.outcomeDetail ?? ''),
    ].join(',');
  });
  // Prepend UTF-8 BOM for proper Chinese rendering in Excel
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}
