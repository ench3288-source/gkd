import { useMemo, useState } from 'react';
import { BarChart3, Download, ScrollText, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog, EmptyState } from '../components/ui';
import type { RealStatsReport } from '../core/protectionCoordinator';
import type { FilterType, InterceptionLog } from '../types/adblock';
import { formatDateTime, getFilterTypeLabel } from '../utils/validators';

interface LogsPageProps {
  logs: InterceptionLog[];
  report: RealStatsReport;
  onExportCsv: () => void;
  onClearLogs: () => void;
}

export function LogsPage({ logs, report, onExportCsv, onClearLogs }: LogsPageProps) {
  const [view, setView] = useState<'logs' | 'report'>('logs');
  const [filterType, setFilterType] = useState<'all' | FilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (filterType !== 'all' && log.filterType !== filterType) return false;
      if (!q) return true;
      return (
        log.domain.toLowerCase().includes(q) ||
        log.ruleName.toLowerCase().includes(q) ||
        (log.appId?.toLowerCase().includes(q) ?? false) ||
        (log.appName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [logs, filterType, searchQuery]);

  const maxDailyCount = useMemo(() => {
    const max = Math.max(
      1,
      ...report.dailyBuckets.map((b) => b.dnsBlocked + b.splashSkipped),
    );
    return max;
  }, [report.dailyBuckets]);

  return (
    <div className="space-y-5">
      {/* View Switcher & Global Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[#e8efeb] p-1 dark:bg-[#16221b]">
          <button
            type="button"
            onClick={() => setView('logs')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              view === 'logs'
                ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397]'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>拦截日志</span>
          </button>
          <button
            type="button"
            onClick={() => setView('report')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              view === 'report'
                ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>真实统计报表</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportCsv}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6e0da] bg-white px-3 py-2 text-xs font-medium text-[#2c3d33] transition-colors hover:bg-[#f2f6f4] disabled:opacity-50 dark:border-[#2a3b31] dark:bg-[#111a15] dark:text-[#d2ded7]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 CSV</span>
          </button>
          {logs.length > 0 ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6e0da] bg-white px-3 py-2 text-xs font-medium text-[#dc2626] hover:bg-[#fef2f2] dark:border-[#2a3b31] dark:bg-[#111a15] dark:text-[#f87171]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Real Stats Report View */}
      {view === 'report' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
              <p className="text-xs text-[#586b60] dark:text-[#8ea397]">今日真实拦截</p>
              <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#0f1b14] dark:text-[#ecf3ee]">
                {report.todayRealBlocked}
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
              <p className="text-xs text-[#586b60] dark:text-[#8ea397]">DNS 拦截 / 放行</p>
              <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#15803d] dark:text-[#4ade80]">
                {report.totalDnsBlocked}
                <span className="ml-1 text-sm font-medium text-[#6d7f75] dark:text-[#8ea397]">
                  / {report.totalDnsAllowed}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
              <p className="text-xs text-[#586b60] dark:text-[#8ea397]">开屏真实跳过</p>
              <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#0f1b14] dark:text-[#ecf3ee]">
                {report.totalSplashSkipped}
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
              <p className="text-xs text-[#586b60] dark:text-[#8ea397]">规则验证记录</p>
              <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#64746b] dark:text-[#8ea397]">
                {report.verificationRunsCount}
              </p>
              <p className="mt-1 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                独立统计 · 不计入拦截率
              </p>
            </div>
          </div>

          {/* 7-Day Distribution Chart */}
          <section className="rounded-xl border border-[#dce6e0] bg-white p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                近 7 日真实拦截趋势
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-[#52645a] dark:text-[#8ea397]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#15803d] dark:bg-[#4ade80]" />
                  <span>DNS 拦截</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#0f766e] dark:bg-[#2dd4bf]" />
                  <span>开屏跳过</span>
                </span>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-7 gap-2 sm:gap-3">
              {report.dailyBuckets.map((bucket) => {
                const total = bucket.dnsBlocked + bucket.splashSkipped;
                const dnsHeight = Math.round((bucket.dnsBlocked / maxDailyCount) * 100);
                const splashHeight = Math.round((bucket.splashSkipped / maxDailyCount) * 100);
                return (
                  <div key={bucket.dateKey} className="flex flex-col items-center gap-1.5">
                    <span className="tabular-nums font-mono text-[11px] text-[#586b60] dark:text-[#8ea397]">
                      {total}
                    </span>
                    <div className="flex h-28 w-full max-w-[38px] flex-col-reverse overflow-hidden rounded-md bg-[#eff4f1] dark:bg-[#17231c]">
                      {bucket.dnsBlocked > 0 ? (
                        <div
                          style={{ height: `${Math.max(dnsHeight, 6)}%` }}
                          className="w-full bg-[#15803d] dark:bg-[#4ade80]"
                          title={`DNS 拦截：${bucket.dnsBlocked}`}
                        />
                      ) : null}
                      {bucket.splashSkipped > 0 ? (
                        <div
                          style={{ height: `${Math.max(splashHeight, 6)}%` }}
                          className="w-full bg-[#0f766e] dark:bg-[#2dd4bf]"
                          title={`开屏跳过：${bucket.splashSkipped}`}
                        />
                      ) : null}
                    </div>
                    <span className="tabular-nums font-mono text-[10px] text-[#6d7f75] dark:text-[#6f8579]">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Top Blocked Targets */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
              高频拦截域名 / 应用排行
            </h3>
            {report.topTargets.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="暂无真实拦截排行数据"
                description="仅统计真实 DNS 拦截与真实无障碍开屏跳过事件，不包含 Web 规则验证测试。"
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
                <ul className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
                  {report.topTargets.map((item, idx) => (
                    <li
                      key={`${item.filterType}-${item.target}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="tabular-nums w-5 font-mono text-[#6d7f75] dark:text-[#6f8579]">
                          {idx + 1}
                        </span>
                        <span className="truncate font-mono text-[#0f1b14] dark:text-[#ecf3ee]">
                          {item.target}
                        </span>
                      </div>
                      <span className="tabular-nums shrink-0 font-medium text-[#15803d] dark:text-[#4ade80]">
                        {item.count} 次 · {getFilterTypeLabel(item.filterType)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          {/* Search and Filter Controls */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7d8f85]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索域名、应用包名或命中规则"
                aria-label="搜索拦截日志"
                className="w-full rounded-lg border border-[#d2ddd6] bg-white py-2 pl-9 pr-3 text-xs text-[#0f1b14] placeholder:text-[#8a9b91] dark:border-[#24342b] dark:bg-[#111a15] dark:text-[#ecf3ee] dark:placeholder:text-[#5d7266]"
              />
            </div>

            <div className="inline-flex rounded-lg bg-[#e8efeb] p-1 dark:bg-[#16221b]">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'dns', label: 'DNS 过滤' },
                  { id: 'splash', label: '开屏广告' },
                  { id: 'popup', label: '弹窗' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilterType(item.id)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === item.id
                      ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                      : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Table Content */}
          {filteredLogs.length === 0 ? (
            <EmptyState
              icon={<ScrollText className="h-5 w-5" />}
              title={logs.length === 0 ? '暂无拦截日志' : '没有匹配的日志记录'}
              description={
                logs.length === 0
                  ? '严格遵循真实性原则：仅在真实 DNS 查询、规则验证或原生无障碍事件发生时记录日志。'
                  : '请尝试调整筛选类型或清空搜索关键词。'
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e5ede8] bg-[#f7faf8] text-[#52645a] dark:border-[#1e2c24] dark:bg-[#142019] dark:text-[#8ea397]">
                    <th className="px-4 py-3 font-medium">域名 / 目标</th>
                    <th className="px-4 py-3 font-medium">命中规则</th>
                    <th className="px-4 py-3 font-medium">过滤类型</th>
                    <th className="px-4 py-3 font-medium">处理结果</th>
                    <th className="px-4 py-3 text-right font-medium">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
                  {filteredLogs.map((log) => (
                    <tr
                      key={log.id}
                      className="transition-colors hover:bg-[#f8fbf9] dark:hover:bg-[#15211b]"
                    >
                      <td className="px-4 py-3 font-mono text-[#0f1b14] dark:text-[#ecf3ee]">
                        {log.domain}
                      </td>
                      <td className="px-4 py-3 text-[#3b4d42] dark:text-[#b2c4b9]">
                        <p>{log.ruleName}</p>
                        {log.outcomeDetail ? (
                          <p className="mt-0.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                            {log.outcomeDetail}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-[#52645a] dark:text-[#8ea397]">
                        {getFilterTypeLabel(log.filterType)}
                        {log.verificationOnly ? '（验证）' : ''}
                      </td>
                      <td
                        className={`px-4 py-3 font-medium ${
                          log.action === 'allowed'
                            ? 'text-[#0f1b14] dark:text-[#ecf3ee]'
                            : 'text-[#15803d] dark:text-[#4ade80]'
                        }`}
                      >
                        {log.action === 'blocked'
                          ? '已拦截'
                          : log.action === 'skipped'
                            ? '已跳过'
                            : '已放行'}
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right font-mono text-[#6d7f75] dark:text-[#6f8579]">
                        {formatDateTime(log.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="清空拦截日志"
        description="确定要清空全部拦截日志记录吗？此操作无法撤销。"
        confirmLabel="清空"
        danger
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          onClearLogs();
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
