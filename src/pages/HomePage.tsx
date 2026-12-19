import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Globe,
  Info,
  Power,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { EmptyState, SectionHeader, Switch } from '../components/ui';
import type {
  FilteringAlert,
  ModuleHealthStatus,
  NetworkRuntimeState,
  RealStatsReport,
} from '../core/protectionCoordinator';
import type { AppSettings, AppTab, InterceptionLog } from '../types/adblock';
import { formatShortTime, getFilterTypeLabel } from '../utils/validators';

interface HomePageProps {
  settings: AppSettings;
  stats: {
    todayBlocked: number;
    totalBlocked: number;
    localSplashRuleCount: number;
    subscriptionRuleCount: number;
    totalActiveRules: number;
    currentUpstreamDisplay: string;
  };
  moduleHealth: ModuleHealthStatus[];
  filteringAlerts: FilteringAlert[];
  networkState: NetworkRuntimeState;
  lastHealthCheckAt: number;
  realStatsReport: RealStatsReport;
  recentLogs: InterceptionLog[];
  onToggleAllProtection: (enabled: boolean) => void;
  onRunHealthCheck: () => void;
  onNavigate: (tab: AppTab) => void;
}

function getHealthColor(severity: ModuleHealthStatus['severity']): string {
  switch (severity) {
    case 'ok':
      return 'text-[#15803d] dark:text-[#4ade80]';
    case 'warning':
      return 'text-[#b45309] dark:text-[#fbbf24]';
    case 'error':
      return 'text-[#dc2626] dark:text-[#f87171]';
    default:
      return 'text-[#64746b] dark:text-[#8ea397]';
  }
}

function renderHealthIcon(id: ModuleHealthStatus['id'], online: boolean) {
  switch (id) {
    case 'dns':
      return <Globe className="h-4 w-4" />;
    case 'splash':
      return <Smartphone className="h-4 w-4" />;
    case 'rules':
      return <ScrollText className="h-4 w-4" />;
    case 'network':
      return online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />;
  }
}

export function HomePage({
  settings,
  stats,
  moduleHealth,
  filteringAlerts,
  networkState,
  lastHealthCheckAt,
  realStatsReport,
  recentLogs,
  onToggleAllProtection,
  onRunHealthCheck,
  onNavigate,
}: HomePageProps) {
  const allActive =
    settings.masterEnabled && settings.dnsFilterEnabled && settings.splashAdEnabled;
  const anyActive =
    settings.masterEnabled && (settings.dnsFilterEnabled || settings.splashAdEnabled);

  const protectionTitle = allActive
    ? '全面保护已开启'
    : anyActive
      ? '部分保护已开启'
      : '保护未启用';
  const protectionBadge = !networkState.online
    ? '离线等待恢复'
    : allActive
      ? '三大模块已联动'
      : anyActive
        ? '可一键开启全部模块'
        : '点击一键启动保护';

  return (
    <div className="space-y-6">
      {/* Unified One-Tap Protection Hero */}
      <section className="rounded-2xl border border-[#dce6e0] bg-white p-5 sm:p-6 dark:border-[#1f2e26] dark:bg-[#111a15]">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                anyActive
                  ? 'bg-[#e6f4ea] text-[#15803d] dark:bg-[#173323] dark:text-[#4ade80]'
                  : 'bg-[#eff3f1] text-[#64746b] dark:bg-[#1a241e] dark:text-[#7e9387]'
              }`}
            >
              {anyActive ? (
                <ShieldCheck className="h-6 w-6" />
              ) : (
                <ShieldOff className="h-6 w-6" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-lg font-semibold text-[#0f1b14] sm:text-xl dark:text-[#ecf3ee]">
                  {protectionTitle}
                </h2>
                <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                  ·
                </span>
                <span
                  className={`text-xs font-medium ${
                    !networkState.online
                      ? 'text-[#dc2626] dark:text-[#f87171]'
                      : anyActive
                        ? 'text-[#15803d] dark:text-[#4ade80]'
                        : 'text-[#64746b] dark:text-[#8ea397]'
                  }`}
                >
                  {protectionBadge}
                </span>
              </div>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-[#52645a] sm:text-sm dark:text-[#8ea397]">
                整合 DNS 网络过滤、开屏广告辅助处理与广告规则管理，无需 Root 或刷机即可统一控制。原生系统 VPN 与无障碍授权需在 Android 端完成。
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-[#ebf0ed] pt-4 sm:border-t-0 sm:pt-0 dark:border-[#1c2922]">
            <button
              type="button"
              onClick={() => onToggleAllProtection(!allActive)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                allActive
                  ? 'border border-[#d2ddd6] bg-[#f4f8f5] text-[#1f3327] hover:bg-[#e7efe9] dark:border-[#2a3b31] dark:bg-[#192820] dark:text-[#ecf3ee]'
                  : 'bg-[#15803d] text-white hover:bg-[#166534]'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              <span>{allActive ? '一键关闭全部' : '一键开启保护'}</span>
            </button>
            <Switch
              checked={anyActive}
              onChange={(next) => onToggleAllProtection(next)}
              label="一键保护总开关"
              size="lg"
            />
          </div>
        </div>

        {/* Notification Bar Live Status Mirror */}
        {settings.notificationBarEnabled ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e3ebe6] bg-[#f7faf8] px-4 py-2.5 text-xs dark:border-[#1e2c24] dark:bg-[#0e1612]">
            <div className="flex min-w-0 items-center gap-2.5 text-[#33463b] dark:text-[#b7c9be]">
              <Bell className="h-3.5 w-3.5 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
              <span className="truncate">
                通知栏状态：{anyActive ? '运行中' : '已暂停'} · 规则 {stats.totalActiveRules} 条 · 今日真实拦截{' '}
                {realStatsReport.todayRealBlocked} 次
                {!networkState.online ? ' · 离线等待恢复' : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => (anyActive ? onToggleAllProtection(false) : onNavigate('settings'))}
              className="shrink-0 whitespace-nowrap font-medium text-[#15803d] hover:underline dark:text-[#4ade80]"
            >
              {anyActive ? '停止保护' : '通知设置'}
            </button>
          </div>
        ) : null}
      </section>

      {/* Real Anomaly / Filtering Alerts */}
      {filteringAlerts.length > 0 ? (
        <section className="space-y-2.5" aria-label="过滤异常提示">
          {filteringAlerts.map((alert) => {
            const isError = alert.severity === 'error';
            const isInfo = alert.severity === 'info';
            return (
              <div
                key={alert.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  isError
                    ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b] dark:border-[#7f1d1d] dark:bg-[#2a1212] dark:text-[#fca5a5]'
                    : isInfo
                      ? 'border-[#dce6e0] bg-[#f4f8f5] text-[#2d4236] dark:border-[#24362c] dark:bg-[#132018] dark:text-[#b9d0c2]'
                      : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e] dark:border-[#92400e]/60 dark:bg-[#2a1f0b] dark:text-[#fcd34d]'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  {isError ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : isInfo ? (
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold">{alert.title}</p>
                    <p className="mt-0.5 opacity-90">{alert.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(alert.targetTab)}
                  className="shrink-0 whitespace-nowrap font-semibold underline-offset-2 hover:underline"
                >
                  {alert.actionLabel}
                </button>
              </div>
            );
          })}
        </section>
      ) : null}

      {/* Real KPI Counters (strictly non-verification events) */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <p className="text-xs font-medium text-[#586b60] dark:text-[#8ea397]">今日真实拦截</p>
          <p className="tabular-nums mt-2 text-2xl font-bold tracking-tight text-[#0f1b14] sm:text-3xl dark:text-[#ecf3ee]">
            {stats.todayBlocked}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
            不含规则验证记录
          </p>
        </div>

        <div className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <p className="text-xs font-medium text-[#586b60] dark:text-[#8ea397]">累计真实拦截</p>
          <p className="tabular-nums mt-2 text-2xl font-bold tracking-tight text-[#0f1b14] sm:text-3xl dark:text-[#ecf3ee]">
            {stats.totalBlocked}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
            DNS {realStatsReport.totalDnsBlocked} · 开屏 {realStatsReport.totalSplashSkipped}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <p className="text-xs font-medium text-[#586b60] dark:text-[#8ea397]">已启用规则</p>
          <p className="tabular-nums mt-2 text-2xl font-bold tracking-tight text-[#15803d] sm:text-3xl dark:text-[#4ade80]">
            {stats.totalActiveRules}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
            上游：{stats.currentUpstreamDisplay}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <p className="text-xs font-medium text-[#586b60] dark:text-[#8ea397]">真实拦截率</p>
          <p className="tabular-nums mt-2 text-2xl font-bold tracking-tight text-[#0f1b14] sm:text-3xl dark:text-[#ecf3ee]">
            {realStatsReport.blockRatePercent}%
          </p>
          <p className="mt-1.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
            规则验证 {realStatsReport.verificationRunsCount} 次（独立统计）
          </p>
        </div>
      </section>

      {/* Unified Service Health Check */}
      <section className="space-y-3">
        <SectionHeader
          title="服务运行状态检测"
          description={`最近检测：${formatShortTime(lastHealthCheckAt)} · 点击任一模块进入详情配置`}
          action={
            <button
              type="button"
              onClick={onRunHealthCheck}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803d] hover:underline dark:text-[#4ade80]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新检测</span>
            </button>
          }
        />

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {moduleHealth.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.targetTab)}
              className="group flex w-full items-start justify-between gap-3 rounded-xl border border-[#dce6e0] bg-white p-4 text-left transition-colors hover:border-[#16a34a]/50 hover:bg-[#fbfdfb] dark:border-[#1f2e26] dark:bg-[#111a15] dark:hover:border-[#22c55e]/40 dark:hover:bg-[#14201a]"
            >
              <div className="flex min-w-0 items-start gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    item.severity === 'ok'
                      ? 'bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]'
                      : item.severity === 'warning'
                        ? 'bg-[#fef3c7] text-[#b45309] dark:bg-[#352611] dark:text-[#fbbf24]'
                        : item.severity === 'error'
                          ? 'bg-[#fee2e2] text-[#dc2626] dark:bg-[#3a1818] dark:text-[#f87171]'
                          : 'bg-[#eff3f1] text-[#64746b] dark:bg-[#1a241e] dark:text-[#8ea397]'
                  }`}
                >
                  {renderHealthIcon(item.id, networkState.online)}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                      {item.label}
                    </span>
                    <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                      ·
                    </span>
                    <span className={`inline-flex items-center gap-1 text-xs font-medium ${getHealthColor(item.severity)}`}>
                      {item.severity === 'ok' ? <CheckCircle2 className="h-3 w-3" /> : null}
                      {item.statusText}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#52645a] dark:text-[#8ea397]">{item.detail}</p>
                </div>
              </div>
              <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-[#7d8f85] transition-transform group-hover:translate-x-0.5 dark:text-[#6f8579]" />
            </button>
          ))}
        </div>
      </section>

      {/* Recent Interception Logs */}
      <section className="space-y-3">
        <SectionHeader
          title="最近拦截记录"
          description="展示最近命中的真实流量与规则记录"
          action={
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-[#15803d] hover:underline dark:text-[#4ade80]"
            >
              查看统计报表
            </button>
          }
        />

        {recentLogs.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-5 w-5" />}
            title="暂无拦截记录"
            description="可在「网络过滤」运行真实 DNS 解析实测，或在 Android 原生端授权 VPN 与无障碍服务后实时写入。"
            action={
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
              >
                前往规则中心
              </button>
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
            <ul className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
              {recentLogs.slice(0, 5).map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                      {log.domain}
                    </p>
                    <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                      {log.ruleName} · {getFilterTypeLabel(log.filterType)}
                      {log.verificationOnly ? '（验证）' : ''}
                    </p>
                  </div>
                  <span className="tabular-nums font-mono text-xs text-[#6d7f75] dark:text-[#6f8579]">
                    {formatShortTime(log.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
