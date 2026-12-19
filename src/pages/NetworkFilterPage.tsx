import React, { useState } from 'react';
import {
  Globe,
  Plus,
  Trash2,
  CheckCircle2,
  Info,
  Play,
  ShieldCheck,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { EmptyState, SectionHeader, Switch } from '../components/ui';
import {
  type AppSettings,
  DNS_UPSTREAM_PRESETS,
  type DnsListEntry,
} from '../types/adblock';
import {
  formatDateTime,
  isValidDomain,
  isValidUpstreamUrl,
  normalizeDomain,
} from '../utils/validators';
import type { DnsQueryOutcome } from '../dns/dnsClient';
import type { DnsBlockMode, DnsRecordType, DnsTransport } from '../dns/dnsCodec';

interface NetworkFilterPageProps {
  settings: AppSettings;
  stats: {
    dnsTotalQueries: number;
    dnsBlocked: number;
    dnsAllowed: number;
    currentUpstreamDisplay: string;
    currentUpstreamEndpoint: string;
    compiledRuleStats: {
      whitelistCount: number;
      blacklistCount: number;
    };
  };
  blacklist: DnsListEntry[];
  whitelist: DnsListEntry[];
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddDnsEntry: (listType: 'blacklist' | 'whitelist', domain: string, note: string) => boolean;
  onToggleDnsEntry: (listType: 'blacklist' | 'whitelist', id: string) => void;
  onRemoveDnsEntry: (listType: 'blacklist' | 'whitelist', id: string) => void;
  onRunDnsQuery: (params: {
    domain: string;
    recordType: DnsRecordType;
    transport: DnsTransport;
    blockMode: DnsBlockMode;
    timeoutMs?: number;
    recordLog?: boolean;
  }) => Promise<DnsQueryOutcome>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function NetworkFilterPage({
  settings,
  stats,
  blacklist,
  whitelist,
  onUpdateSettings,
  onAddDnsEntry,
  onToggleDnsEntry,
  onRemoveDnsEntry,
  onRunDnsQuery,
  onNotify,
}: NetworkFilterPageProps) {
  const [activeList, setActiveList] = useState<'blacklist' | 'whitelist'>('blacklist');
  const [domainInput, setDomainInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [domainError, setDomainError] = useState<string | null>(null);
  const [customInput, setCustomInput] = useState(settings.customDnsUpstream);
  const [customError, setCustomError] = useState<string | null>(null);

  // Live DNS query & wire-packet tester state
  const [testDomain, setTestDomain] = useState('example.com');
  const [recordType, setRecordType] = useState<DnsRecordType>('A');
  const [transport, setTransport] = useState<DnsTransport>('UDP');
  const [blockMode, setBlockMode] = useState<DnsBlockMode>('zero-ip');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<DnsQueryOutcome | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const entries = activeList === 'blacklist' ? blacklist : whitelist;

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeDomain(domainInput);
    if (!isValidDomain(normalized)) {
      setDomainError('请输入有效域名，例如 ads.example.com 或 *.tracker.example.com');
      return;
    }
    setDomainError(null);
    const ok = onAddDnsEntry(activeList, normalized, noteInput);
    if (ok) {
      setDomainInput('');
      setNoteInput('');
    }
  };

  const handleSaveCustomUpstream = () => {
    if (!isValidUpstreamUrl(customInput)) {
      setCustomError('请输入有效的 DoH (https://...)、DoT (tls://...) 或 IP 地址');
      return;
    }
    setCustomError(null);
    onUpdateSettings({ dnsUpstreamId: 'custom', customDnsUpstream: customInput.trim() });
    onNotify('自定义 DNS 上游已保存', 'success');
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeDomain(testDomain);
    if (!isValidDomain(normalized)) {
      setTestError('请输入有效域名进行解析与规则测试');
      return;
    }
    setTestError(null);
    setTesting(true);
    try {
      const outcome = await onRunDnsQuery({
        domain: normalized,
        recordType,
        transport,
        blockMode,
        timeoutMs: 5000,
        recordLog: true,
      });
      setTestResult(outcome);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* DNS Switch Banner */}
      <section className="rounded-2xl border border-[#dce6e0] bg-white p-5 sm:p-6 dark:border-[#1f2e26] dark:bg-[#111a15]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                settings.dnsFilterEnabled
                  ? 'bg-[#e6f4ea] text-[#15803d] dark:bg-[#173323] dark:text-[#4ade80]'
                  : 'bg-[#eff3f1] text-[#64746b] dark:bg-[#1a241e] dark:text-[#7e9387]'
              }`}
            >
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-base font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                  DNS 过滤引擎
                </h2>
                <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                  ·
                </span>
                <span className="text-xs font-medium text-[#15803d] dark:text-[#4ade80]">
                  规则引擎与 DoH 验证已就绪
                </span>
                <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                  ·
                </span>
                <span className="text-xs font-medium text-[#d97706] dark:text-[#fbbf24]">
                  系统 VPN 需在 Android 原生构建运行
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#52645a] dark:text-[#8ea397]">
                已在 Android 模块中新增 <code className="font-mono">AdBlockVpnService</code>（DNS 专用路由 <code className="font-mono">198.18.0.2/32</code> 与 <code className="font-mono">fd00:198:18::2/128</code>，不劫持普通流量）。当前 Web 端可直接验证真实 RFC 1035 报文编码、规则优先级与 DoH 上游转发。
              </p>
            </div>
          </div>
          <Switch
            checked={settings.dnsFilterEnabled}
            onChange={(next) => {
              onUpdateSettings({ dnsFilterEnabled: next });
              onNotify(
                next
                  ? '已启用 DNS 过滤配置（Web 端无法弹出 Android VpnService.prepare 授权框）'
                  : '已停止 DNS 过滤配置',
                'info',
              );
            }}
            label="DNS 过滤开关"
          />
        </div>
      </section>

      {/* DNS Filter Statistics */}
      <section className="space-y-3">
        <SectionHeader
          title="DNS 过滤统计"
          description={`已编译有效规则：白名单 ${stats.compiledRuleStats.whitelistCount} 条 · 黑名单/订阅 ${stats.compiledRuleStats.blacklistCount} 条（与拦截日志严格一致）`}
        />
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">解析总数</p>
            <p className="tabular-nums mt-1.5 text-xl font-bold text-[#0f1b14] sm:text-2xl dark:text-[#ecf3ee]">
              {stats.dnsTotalQueries}
            </p>
          </div>
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">已拦截域名</p>
            <p className="tabular-nums mt-1.5 text-xl font-bold text-[#15803d] sm:text-2xl dark:text-[#4ade80]">
              {stats.dnsBlocked}
            </p>
          </div>
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">已放行域名</p>
            <p className="tabular-nums mt-1.5 text-xl font-bold text-[#0f1b14] sm:text-2xl dark:text-[#ecf3ee]">
              {stats.dnsAllowed}
            </p>
          </div>
        </div>
      </section>

      {/* Live DNS Query & Rule Engine Tester */}
      <section className="space-y-3">
        <SectionHeader
          title="DNS 过滤实测台"
          description="真实执行本地规则匹配、RFC 1035 报文构造与 DoH 上游解析，结果同步写入拦截日志与上方统计"
        />

        <div className="rounded-2xl border border-[#dce6e0] bg-white p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <form onSubmit={handleRunTest} className="space-y-3.5">
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={testDomain}
                onChange={(e) => {
                  setTestDomain(e.target.value);
                  if (testError) setTestError(null);
                }}
                placeholder="输入域名，例如 example.com 或 ads.example.com"
                aria-label="测试域名"
                className="flex-1 rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] placeholder:font-sans placeholder:text-[#8a9b91] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee] dark:placeholder:text-[#5d7266]"
              />
              <button
                type="submit"
                disabled={testing}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534] disabled:opacity-60"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>{testing ? '解析中...' : '执行 DNS 查询'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[#586b60] dark:text-[#8ea397]">记录类型</span>
                <div className="inline-flex rounded-lg bg-[#e8efeb] p-0.5 dark:bg-[#16221b]">
                  {(['A', 'AAAA'] as DnsRecordType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setRecordType(t)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                        recordType === t
                          ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                          : 'text-[#52645a] dark:text-[#8ea397]'
                      }`}
                    >
                      {t === 'A' ? 'IPv4 (A)' : 'IPv6 (AAAA)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[#586b60] dark:text-[#8ea397]">传输封包</span>
                <div className="inline-flex rounded-lg bg-[#e8efeb] p-0.5 dark:bg-[#16221b]">
                  {(['UDP', 'TCP'] as DnsTransport[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTransport(t)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                        transport === t
                          ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                          : 'text-[#52645a] dark:text-[#8ea397]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[#586b60] dark:text-[#8ea397]">拦截响应</span>
                <div className="inline-flex rounded-lg bg-[#e8efeb] p-0.5 dark:bg-[#16221b]">
                  {(
                    [
                      { id: 'zero-ip', label: '0.0.0.0 / ::' },
                      { id: 'nxdomain', label: 'NXDOMAIN' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setBlockMode(m.id)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                        blockMode === m.id
                          ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                          : 'text-[#52645a] dark:text-[#8ea397]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {testError ? (
              <p className="text-xs text-[#dc2626] dark:text-[#f87171]">{testError}</p>
            ) : null}
          </form>

          {testResult ? (
            <div className="mt-4 space-y-2.5 rounded-xl border border-[#e3ebe6] bg-[#f7faf8] p-4 text-xs dark:border-[#1f2e26] dark:bg-[#0d1511]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="font-mono font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                    {testResult.domain}
                  </span>
                  <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                    ·
                  </span>
                  <span
                    className={`font-medium ${
                      testResult.action === 'blocked'
                        ? 'text-[#15803d] dark:text-[#4ade80]'
                        : testResult.error
                          ? 'text-[#b45309] dark:text-[#fbbf24]'
                          : 'text-[#0f1b14] dark:text-[#ecf3ee]'
                    }`}
                  >
                    {testResult.action === 'blocked'
                      ? '已拦截（返回本地合成响应）'
                      : testResult.error
                        ? '转发未完成'
                        : '已放行（上游解析成功）'}
                  </span>
                </div>
                <span className="tabular-nums font-mono text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                  {testResult.latencyMs} ms
                </span>
              </div>

              <p className="text-[#415349] dark:text-[#9cb1a5]">
                命中来源：{testResult.matchResult.matchedRule ?? '未命中拦截规则，转发上游 DNS'}
              </p>

              {testResult.answers.length > 0 ? (
                <div className="space-y-1 font-mono text-[11px] text-[#1d3125] dark:text-[#c7ded0]">
                  {testResult.answers.map((ans, idx) => (
                    <div key={`${ans}-${idx}`}>{ans}</div>
                  ))}
                </div>
              ) : null}

              {testResult.error ? (
                <p className="text-[#b45309] dark:text-[#fbbf24]">{testResult.error}</p>
              ) : null}

              <div className="space-y-1 border-t border-[#e5ede8] pt-2.5 font-mono text-[10px] text-[#6d7f75] dark:border-[#1c2922] dark:text-[#6f8579]">
                <div className="break-all">REQ ({testResult.transport}): {testResult.queryPacketHex}</div>
                {testResult.responsePacketHex ? (
                  <div className="break-all">RSP ({testResult.transport}): {testResult.responsePacketHex}</div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Current DNS Upstream Selector */}
      <section className="space-y-3">
        <SectionHeader
          title="当前 DNS 上游"
          description={`当前选定：${stats.currentUpstreamDisplay}`}
        />

        <div className="rounded-2xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
          <div className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
            {DNS_UPSTREAM_PRESETS.map((preset) => {
              const selected = settings.dnsUpstreamId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ dnsUpstreamId: preset.id });
                    if (preset.id !== 'custom') {
                      setCustomError(null);
                      onNotify(`已切换 DNS 上游为 ${preset.name}`, 'success');
                    }
                  }}
                  className={`flex w-full items-start justify-between gap-4 px-4 py-3.5 text-left transition-colors sm:px-5 ${
                    selected
                      ? 'bg-[#f1f9f3] dark:bg-[#15261c]'
                      : 'hover:bg-[#f8fbf9] dark:hover:bg-[#15201a]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                        {preset.name}
                      </span>
                      <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                        ·
                      </span>
                      <span className="font-mono text-xs text-[#586b60] dark:text-[#8ea397]">
                        {preset.protocol}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                      {preset.description}
                    </p>
                    {preset.endpoint ? (
                      <p className="mt-1 truncate font-mono text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                        {preset.endpoint}
                      </p>
                    ) : null}
                  </div>
                  <div className="mt-1 shrink-0">
                    {selected ? (
                      <CheckCircle2 className="h-5 w-5 text-[#15803d] dark:text-[#4ade80]" />
                    ) : (
                      <span className="block h-5 w-5 rounded-full border border-[#c7d3cc] dark:border-[#32463a]" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {settings.dnsUpstreamId === 'custom' ? (
            <div className="border-t border-[#eaf0ec] px-4 py-4 sm:px-5 dark:border-[#1c2922]">
              <label
                htmlFor="custom-dns-input"
                className="block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]"
              >
                自定义上游地址
              </label>
              <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="custom-dns-input"
                  type="text"
                  value={customInput}
                  onChange={(e) => {
                    setCustomInput(e.target.value);
                    if (customError) setCustomError(null);
                  }}
                  placeholder="https://dns.example.com/dns-query 或 223.5.5.5"
                  className="flex-1 rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] placeholder:text-[#8a9b91] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee] dark:placeholder:text-[#5d7266]"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomUpstream}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
                >
                  保存上游
                </button>
              </div>
              {customError ? (
                <p className="mt-1.5 text-xs text-[#dc2626] dark:text-[#f87171]">{customError}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* DNS Blacklist / Whitelist Management */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
              黑白名单管理
            </h2>
            <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
              优先级：白名单 &gt; 黑名单 &gt; 本地 DNS 规则 &gt; 订阅规则（实时编译生效）
            </p>
          </div>

          {/* Interactive Segmented Control */}
          <div className="inline-flex rounded-lg bg-[#e8efeb] p-1 dark:bg-[#16221b]">
            <button
              type="button"
              onClick={() => {
                setActiveList('blacklist');
                setDomainError(null);
              }}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activeList === 'blacklist'
                  ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                  : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
              }`}
            >
              DNS 黑名单 ({blacklist.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveList('whitelist');
                setDomainError(null);
              }}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activeList === 'whitelist'
                  ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                  : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
              }`}
            >
              DNS 白名单 ({whitelist.length})
            </button>
          </div>
        </div>

        {/* Add domain form */}
        <form
          onSubmit={handleAddDomain}
          className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="text"
              value={domainInput}
              onChange={(e) => {
                setDomainInput(e.target.value);
                if (domainError) setDomainError(null);
              }}
              placeholder={
                activeList === 'blacklist'
                  ? '输入要拦截的域名，如 *.ads.example.com'
                  : '输入要放行的域名，如 api.example.com'
              }
              aria-label="域名"
              className="rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] placeholder:font-sans placeholder:text-[#8a9b91] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee] dark:placeholder:text-[#5d7266]"
            />
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="备注说明（可选）"
              aria-label="备注说明"
              className="rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 text-xs text-[#0f1b14] placeholder:text-[#8a9b91] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee] dark:placeholder:text-[#5d7266]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加到{activeList === 'blacklist' ? '黑名单' : '白名单'}</span>
            </button>
          </div>
          {domainError ? (
            <p className="mt-2 text-xs text-[#dc2626] dark:text-[#f87171]">{domainError}</p>
          ) : null}
        </form>

        {/* Entries list */}
        {entries.length === 0 ? (
          <EmptyState
            icon={<Info className="h-5 w-5" />}
            title={activeList === 'blacklist' ? 'DNS 黑名单为空' : 'DNS 白名单为空'}
            description={
              activeList === 'blacklist'
                ? '添加广告或追踪域名后，可在上方「DNS 过滤实测台」立即验证过滤响应。'
                : '添加需要放行的域名后，即使命中黑名单或订阅规则也会优先放行。'
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
            <ul className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate font-mono text-xs font-medium ${
                        entry.enabled
                          ? 'text-[#0f1b14] dark:text-[#ecf3ee]'
                          : 'text-[#87998f] line-through dark:text-[#5c7065]'
                      }`}
                    >
                      {entry.domain}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                      {entry.note ? `${entry.note} · ` : ''}
                      {formatDateTime(entry.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <Switch
                      checked={entry.enabled}
                      onChange={() => onToggleDnsEntry(activeList, entry.id)}
                      label={`切换 ${entry.domain}`}
                    />
                    <button
                      type="button"
                      onClick={() => onRemoveDnsEntry(activeList, entry.id)}
                      aria-label={`删除 ${entry.domain}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6d7f75] transition-colors hover:bg-[#fee2e2] hover:text-[#dc2626] dark:text-[#7f9488] dark:hover:bg-[#3a1818] dark:hover:text-[#f87171]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Android Private DNS & Safety Architecture Note */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex items-start gap-3 rounded-xl border border-[#e3ebe6] bg-[#fafcfb] p-4 text-xs leading-relaxed text-[#44574c] dark:border-[#1c2922] dark:bg-[#0e1612] dark:text-[#92a79b]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706] dark:text-[#fbbf24]" />
          <div>
            <p className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
              Android 私人 DNS 兼容性说明
            </p>
            <p className="mt-1">
              当系统开启「私人 DNS（DoT 严格模式）」时，部分 Android 版本会绕过 VPN 提供的本地 DNS 地址。已在 <code className="font-mono">AdBlockVpnService</code> 中通过 <code className="font-mono">LinkProperties.isPrivateDnsActive</code> 实时检测并提示，不承诺所有厂商 ROM 行为一致。
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-xl border border-[#e3ebe6] bg-[#fafcfb] p-4 text-xs leading-relaxed text-[#44574c] dark:border-[#1c2922] dark:bg-[#0e1612] dark:text-[#92a79b]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
          <div>
            <p className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
              安全与路由边界承诺
            </p>
            <p className="mt-1">
              仅向 TUN 接口添加 <code className="font-mono">/32</code> 与 <code className="font-mono">/128</code> 虚拟 DNS 路由，绝不接管 <code className="font-mono">0.0.0.0/0</code>；不连接第三方远程 VPN、不上传浏览记录、不解密 HTTPS。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
