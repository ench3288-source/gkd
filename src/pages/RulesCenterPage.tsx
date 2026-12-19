import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  Switch,
} from '../components/ui';
import type {
  AppSettings,
  FilterType,
  LocalRule,
  RuleSubscription,
  SplashPrecision,
} from '../types/adblock';
import type { RuleConflict } from '../dns/ruleManagement';
import { PRESET_RULE_LIBRARIES } from '../dns/rulePresets';
import { resolveRulePrecision } from '../splash/splashEngine';
import {
  formatDateTime,
  getFilterTypeLabel,
  validateRuleExpression,
} from '../utils/validators';

interface RulesCenterPageProps {
  settings: AppSettings;
  subscriptions: RuleSubscription[];
  localRules: LocalRule[];
  ruleConflicts: RuleConflict[];
  initialSection?: 'subscriptions' | 'local';
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddRemoteSubscription: (
    url: string,
    customName?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onImportSubscriptionContent: (
    rawText: string,
    customName?: string,
    sourceLabel?: string,
  ) => { ok: boolean; error?: string; issueCount?: number };
  onToggleSubscription: (id: string) => void;
  onDeleteSubscription: (id: string) => void;
  onRefreshSubscription: (id: string) => Promise<void>;
  onRefreshAllSubscriptions: () => Promise<void>;
  onAddLocalRule: (input: {
    name: string;
    type: FilterType;
    target: string;
    expression: string;
    description: string;
    activityIds?: string[];
    adScreenKeyword?: string;
    precision?: SplashPrecision;
    tested?: boolean;
  }) => void;
  onUpdateLocalRule: (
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
    },
  ) => void;
  onToggleLocalRule: (id: string) => void;
  onDeleteLocalRule: (id: string) => void;
}

export function RulesCenterPage({
  settings,
  subscriptions,
  localRules,
  ruleConflicts,
  initialSection = 'subscriptions',
  onUpdateSettings,
  onAddRemoteSubscription,
  onImportSubscriptionContent,
  onToggleSubscription,
  onDeleteSubscription,
  onRefreshSubscription,
  onRefreshAllSubscriptions,
  onAddLocalRule,
  onUpdateLocalRule,
  onToggleLocalRule,
  onDeleteLocalRule,
}: RulesCenterPageProps) {
  const [section, setSection] = useState<'subscriptions' | 'local'>(initialSection);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [addingPresetId, setAddingPresetId] = useState<string | null>(null);
  const [showConflicts, setShowConflicts] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add subscription modal
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [subMode, setSubMode] = useState<'url' | 'paste'>('url');
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subContent, setSubContent] = useState('');
  const [subError, setSubError] = useState<string | null>(null);
  const [subSubmitting, setSubSubmitting] = useState(false);

  // Add / edit local rule modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<FilterType>('splash');
  const [ruleTarget, setRuleTarget] = useState('');
  const [ruleExpression, setRuleExpression] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleActivityIds, setRuleActivityIds] = useState('');
  const [ruleAdKeyword, setRuleAdKeyword] = useState('');
  const [rulePrecision, setRulePrecision] = useState<SplashPrecision>('exact');
  const [ruleError, setRuleError] = useState<string | null>(null);

  // Confirm delete dialog
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'subscription' | 'rule';
    id: string;
    name: string;
  } | null>(null);

  const openAddSubModal = (mode: 'url' | 'paste' = 'url') => {
    setSubMode(mode);
    setSubName('');
    setSubUrl('');
    setSubContent('');
    setSubError(null);
    setSubModalOpen(true);
  };

  const openAddRuleModal = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleType('dns');
    setRuleTarget('');
    setRuleExpression('');
    setRuleDesc('');
    setRuleActivityIds('');
    setRuleAdKeyword('');
    setRulePrecision('exact');
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: LocalRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleType(rule.type);
    setRuleTarget(rule.target);
    setRuleExpression(rule.expression);
    setRuleDesc(rule.description);
    setRuleActivityIds((rule.activityIds ?? []).join(', '));
    setRuleAdKeyword(rule.adScreenKeyword ?? '');
    setRulePrecision(rule.type === 'splash' ? resolveRulePrecision(rule) : 'exact');
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.(json5?|txt)$/i, '');
      const res = onImportSubscriptionContent(text, baseName, `file://${file.name}`);
      if (!res.ok) {
        setSubMode('paste');
        setSubName(baseName);
        setSubContent(text);
        setSubError(res.error || '导入文件格式错误');
        setSubModalOpen(true);
      }
    } catch {
      setSubMode('paste');
      setSubError('读取文件失败，请尝试粘贴内容导入');
      setSubModalOpen(true);
    }
  };

  const handleSubmitSub = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubError(null);

    if (subMode === 'url') {
      setSubSubmitting(true);
      const res = await onAddRemoteSubscription(subUrl, subName);
      setSubSubmitting(false);
      if (!res.ok) {
        setSubError(res.error || '添加订阅失败');
        return;
      }
      setSubModalOpen(false);
    } else {
      const res = onImportSubscriptionContent(subContent, subName);
      if (!res.ok) {
        setSubError(res.error || '解析订阅内容失败');
        return;
      }
      setSubModalOpen(false);
    }
  };

  const handleSubmitRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) {
      setRuleError('请输入规则名称');
      return;
    }
    const exprErr = validateRuleExpression(ruleType, ruleExpression);
    if (exprErr) {
      setRuleError(exprErr);
      return;
    }
    setRuleError(null);
    const activityIds =
      ruleType === 'splash'
        ? ruleActivityIds
            .split(/[,，\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    const payload = {
      name: ruleName,
      type: ruleType,
      target:
        ruleTarget.trim() || (ruleType === 'dns' ? ruleExpression.trim() : '全局应用'),
      expression: ruleExpression,
      description: ruleDesc,
      activityIds,
      adScreenKeyword: ruleType === 'splash' ? ruleAdKeyword.trim() || undefined : undefined,
      precision: ruleType === 'splash' ? rulePrecision : undefined,
    };
    if (editingRuleId) {
      onUpdateLocalRule(editingRuleId, payload);
    } else {
      onAddLocalRule(payload);
    }
    setRuleModalOpen(false);
  };

  const handleRefresh = async (id: string) => {
    setRefreshingId(id);
    await onRefreshSubscription(id);
    setRefreshingId(null);
  };

  const handleRefreshAll = async () => {
    setRefreshingAll(true);
    await onRefreshAllSubscriptions();
    setRefreshingAll(false);
  };

  const handleAddPreset = async (presetId: string, url: string, name: string) => {
    setAddingPresetId(presetId);
    await onAddRemoteSubscription(url, name);
    setAddingPresetId(null);
  };

  return (
    <div className="space-y-5">
      {/* Hidden file picker for JSON / JSON5 / TXT rule import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.json5,.txt"
        onChange={handleFileSelected}
        className="hidden"
        aria-label="选择规则文件导入"
      />

      {/* Conflict Detection Banner */}
      {ruleConflicts.length > 0 ? (
        <section className="rounded-xl border border-[#f59e0b]/40 bg-[#fffbeb] p-4 text-xs dark:border-[#92400e]/60 dark:bg-[#2a1f0b]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#92400e] dark:text-[#fcd34d]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="font-semibold">
                检测到 {ruleConflicts.length} 处黑白名单冲突 · 已按「白名单优先」自动放行
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowConflicts((prev) => !prev)}
              className="font-medium text-[#92400e] underline dark:text-[#fcd34d]"
            >
              {showConflicts ? '收起详情' : '查看冲突项'}
            </button>
          </div>
          {showConflicts ? (
            <ul className="mt-3 divide-y divide-[#fde68a]/60 border-t border-[#fde68a]/60 pt-2 dark:divide-[#78350f]/50 dark:border-[#78350f]/50">
              {ruleConflicts.slice(0, 20).map((conflict) => (
                <li
                  key={conflict.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px] text-[#78350f] dark:text-[#fde68a]"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold">{conflict.domain}</span>
                    <span aria-hidden="true" className="mx-1.5 opacity-60">
                      ·
                    </span>
                    <span>
                      {conflict.whitelistRule} 覆盖 {conflict.blacklistRule}
                    </span>
                  </div>
                  <span className="shrink-0 font-medium">{conflict.resolution}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {/* Header Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="inline-flex rounded-lg bg-[#e8efeb] p-1 dark:bg-[#16221b]">
          <button
            type="button"
            onClick={() => setSection('subscriptions')}
            className={`whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
              section === 'subscriptions'
                ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
            }`}
          >
            规则订阅 ({subscriptions.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('local')}
            className={`whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
              section === 'local'
                ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                : 'text-[#52645a] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
            }`}
          >
            本地规则 ({localRules.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {section === 'subscriptions' ? (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6e0da] bg-white px-3.5 py-2 text-xs font-medium text-[#2c3d33] transition-colors hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#111a15] dark:text-[#d2ded7] dark:hover:bg-[#18261e]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>导入 JSON 文件</span>
              </button>
              <button
                type="button"
                onClick={() => openAddSubModal('url')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加订阅</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={openAddRuleModal}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加本地规则</span>
            </button>
          )}
        </div>
      </div>

      {/* Auto-update policy strip for Subscriptions */}
      {section === 'subscriptions' ? (
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-[#dce6e0] bg-white px-4 py-3.5 sm:flex-row sm:items-center dark:border-[#1f2e26] dark:bg-[#111a15]">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-medium text-[#0f1b14] dark:text-[#ecf3ee]">自动更新订阅</span>
            <Switch
              checked={settings.autoUpdateSubscriptions}
              onChange={(next) => onUpdateSettings({ autoUpdateSubscriptions: next })}
              label="自动更新订阅"
            />
            {settings.autoUpdateSubscriptions ? (
              <div className="inline-flex rounded-lg bg-[#e8efeb] p-0.5 dark:bg-[#16221b]">
                {([1, 6, 24] as const).map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    onClick={() => onUpdateSettings({ autoUpdateIntervalHours: hours })}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      settings.autoUpdateIntervalHours === hours
                        ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                        : 'text-[#52645a] dark:text-[#8ea397]'
                    }`}
                  >
                    每 {hours} 小时
                  </button>
                ))}
              </div>
            ) : null}
            <span className="text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
              上次检查：{formatDateTime(settings.lastAutoUpdateCheckAt)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshingAll || subscriptions.length === 0}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6e0da] bg-white px-3 py-1.5 text-xs font-medium text-[#2c3d33] transition-colors hover:bg-[#f2f6f4] disabled:opacity-50 dark:border-[#2a3b31] dark:bg-[#16221b] dark:text-[#d2ded7]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
            <span>{refreshingAll ? '检查中...' : '更新全部订阅'}</span>
          </button>
        </section>
      ) : null}

      {/* Subscriptions Section */}
      {section === 'subscriptions' ? (
        <div className="space-y-5">
          {/* Official Preset Rule Libraries (AdGuard DNS Filter & OISD) */}
          <section className="space-y-2.5">
            <div>
              <h2 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                内置规则库（一键添加）
              </h2>
              <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                官方 AdGuard DNS Filter 与 OISD 过滤列表，添加后将真实拉取并接入 DNS 引擎
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {PRESET_RULE_LIBRARIES.map((preset) => {
                const alreadyAdded = subscriptions.some((s) => s.url === preset.url);
                const loading = addingPresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className="flex flex-col justify-between rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2">
                        <h3 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                          {preset.name}
                        </h3>
                        <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                          ·
                        </span>
                        <span className="text-[11px] text-[#586b60] dark:text-[#8ea397]">
                          {preset.author}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#52645a] dark:text-[#8ea397]">
                        {preset.description}
                      </p>
                      <p className="mt-2 truncate font-mono text-[10px] text-[#6d7f75] dark:text-[#6f8579]">
                        {preset.url}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={alreadyAdded || loading}
                      onClick={() => handleAddPreset(preset.id, preset.url, preset.name)}
                      className={`mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        alreadyAdded
                          ? 'cursor-default border border-[#dce6e0] bg-[#f4f8f5] text-[#586b60] dark:border-[#1f2e26] dark:bg-[#16221b] dark:text-[#8ea397]'
                          : 'bg-[#15803d] text-white hover:bg-[#166534] disabled:opacity-60'
                      }`}
                    >
                      {loading ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          <span>正在拉取...</span>
                        </>
                      ) : alreadyAdded ? (
                        <span>已添加到订阅</span>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          <span>一键添加</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {subscriptions.length === 0 ? (
            <EmptyState
              icon={<Rss className="h-5 w-5" />}
              title="尚未添加规则订阅"
              description="点击上方「一键添加」订阅 AdGuard DNS Filter 或 OISD，或导入本地 JSON/JSON5 规则文件。"
              action={
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6e0da] bg-white px-4 py-2 text-xs font-medium text-[#2c3d33] hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#d2ded7]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>导入 JSON 文件</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddSubModal('url')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>添加自定义 URL</span>
                  </button>
                </div>
              }
            />
          ) : null}

          {subscriptions.length > 0 ? (
          <div className="space-y-3">
            {subscriptions.map((sub) => {
              const versionText =
                sub.versionLabel ?? (sub.version !== null ? `v${sub.version}` : null);
              const dnsCount = (sub.dnsDomains?.length ?? 0) + (sub.dnsWhitelistDomains?.length ?? 0);
              const issueCount = sub.formatIssues?.length ?? 0;

              return (
                <div
                  key={sub.id}
                  className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h3 className="text-sm font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                          {sub.name}
                        </h3>
                        <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                          ·
                        </span>
                        <span className="text-xs text-[#586b60] dark:text-[#8ea397]">
                          {sub.sourceType === 'remote' ? '远程订阅' : '本地导入'}
                        </span>
                        {versionText ? (
                          <>
                            <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                              ·
                            </span>
                            <span className="tabular-nums font-mono text-xs font-medium text-[#15803d] dark:text-[#4ade80]">
                              {versionText}
                            </span>
                          </>
                        ) : null}
                      </div>

                      <p className="mt-1 truncate font-mono text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                        {sub.url}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#52645a] dark:text-[#8ea397]">
                        <span className="tabular-nums">规则 {sub.ruleCount} 条</span>
                        {dnsCount > 0 ? (
                          <>
                            <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                              ·
                            </span>
                            <span className="tabular-nums">已接入 DNS 域名 {dnsCount} 条</span>
                          </>
                        ) : null}
                        <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                          ·
                        </span>
                        <span className="tabular-nums">
                          有效版本更新于 {formatDateTime(sub.lastUpdatedAt)}
                        </span>
                        {sub.author ? (
                          <>
                            <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                              ·
                            </span>
                            <span>作者 {sub.author}</span>
                          </>
                        ) : null}
                      </div>

                      {sub.lastError ? (
                        <p className="mt-2 text-xs text-[#b45309] dark:text-[#fbbf24]">
                          {sub.lastError}
                          {sub.preservedPreviousVersion && versionText
                            ? `（当前生效：${versionText}）`
                            : ''}
                        </p>
                      ) : null}

                      {issueCount > 0 ? (
                        <div className="mt-2 rounded-lg bg-[#fffbeb] px-3 py-2 text-[11px] text-[#92400e] dark:bg-[#2a1f0b] dark:text-[#fcd34d]">
                          <p className="font-medium">解析时发现 {issueCount} 条格式异常（已跳过异常项）：</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono">
                            {sub.formatIssues?.slice(0, 5).map((issue, idx) => (
                              <li key={`${sub.id}-issue-${idx}`}>{issue}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRefresh(sub.id)}
                        disabled={refreshingId === sub.id}
                        aria-label={`更新订阅 ${sub.name}`}
                        title="手动更新"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52645a] transition-colors hover:bg-[#eff4f1] hover:text-[#15803d] disabled:opacity-50 dark:text-[#8ea397] dark:hover:bg-[#1a2820] dark:hover:text-[#4ade80]"
                      >
                        <RefreshCw
                          className={`h-4 w-4 ${refreshingId === sub.id ? 'animate-spin' : ''}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({ kind: 'subscription', id: sub.id, name: sub.name })
                        }
                        aria-label={`删除订阅 ${sub.name}`}
                        title="删除订阅"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6d7f75] transition-colors hover:bg-[#fee2e2] hover:text-[#dc2626] dark:text-[#7f9488] dark:hover:bg-[#3a1818] dark:hover:text-[#f87171]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <Switch
                        checked={sub.enabled}
                        onChange={() => onToggleSubscription(sub.id)}
                        label={`切换订阅 ${sub.name}`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          ) : null}
        </div>
      ) : null}

      {/* Local Rules Section */}
      {section === 'local' ? (
        localRules.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="暂无本地规则"
            description="创建自定义 DNS 广告域名规则、开屏广告 GKD 选择器规则或应用内弹窗规则。DNS 类规则将实时同步至 DNS 过滤引擎。"
            action={
              <button
                type="button"
                onClick={openAddRuleModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加第一条规则</span>
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            {localRules.map((rule) => (
              <div
                key={rule.id}
                className="rounded-xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3
                        className={`text-sm font-semibold ${
                          rule.enabled
                            ? 'text-[#0f1b14] dark:text-[#ecf3ee]'
                            : 'text-[#87998f] line-through dark:text-[#5c7065]'
                        }`}
                      >
                        {rule.name}
                      </h3>
                      <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                        ·
                      </span>
                      <span className="text-xs font-medium text-[#15803d] dark:text-[#4ade80]">
                        {getFilterTypeLabel(rule.type)}
                      </span>
                      <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                        ·
                      </span>
                      <span className="font-mono text-xs text-[#586b60] dark:text-[#8ea397]">
                        {rule.target}
                      </span>
                      {rule.type === 'splash' ? (
                        <>
                          <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                            ·
                          </span>
                          <span
                            className={`text-xs font-medium ${
                              resolveRulePrecision(rule) === 'exact'
                                ? 'text-[#15803d] dark:text-[#4ade80]'
                                : 'text-[#b45309] dark:text-[#fbbf24]'
                            }`}
                          >
                            {resolveRulePrecision(rule) === 'exact' ? '精确规则' : '兜底规则'}
                          </span>
                          <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                            ·
                          </span>
                          <span
                            className={`text-xs font-medium ${
                              rule.tested
                                ? 'text-[#15803d] dark:text-[#4ade80]'
                                : 'text-[#6d7f75] dark:text-[#8ea397]'
                            }`}
                          >
                            {rule.tested ? '已测试' : '待测试'}
                          </span>
                        </>
                      ) : null}
                    </div>

                    <div className="mt-2 overflow-x-auto rounded-lg bg-[#f4f8f5] px-3 py-2 font-mono text-xs text-[#1d3125] dark:bg-[#0d1511] dark:text-[#c7ded0]">
                      {rule.expression}
                    </div>

                    <p className="mt-2 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                      {rule.activityIds && rule.activityIds.length > 0
                        ? `界面：${rule.activityIds.join(', ')} · `
                        : ''}
                      {rule.adScreenKeyword ? `广告标识：${rule.adScreenKeyword} · ` : ''}
                      {rule.description ? `${rule.description} · ` : ''}
                      更新于 {formatDateTime(rule.updatedAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => openEditRuleModal(rule)}
                      aria-label={`编辑规则 ${rule.name}`}
                      title="编辑"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52645a] transition-colors hover:bg-[#eff4f1] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:bg-[#1a2820] dark:hover:text-[#ecf3ee]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ kind: 'rule', id: rule.id, name: rule.name })
                      }
                      aria-label={`删除规则 ${rule.name}`}
                      title="删除"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6d7f75] transition-colors hover:bg-[#fee2e2] hover:text-[#dc2626] dark:text-[#7f9488] dark:hover:bg-[#3a1818] dark:hover:text-[#f87171]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <Switch
                      checked={rule.enabled}
                      onChange={() => onToggleLocalRule(rule.id)}
                      label={`切换规则 ${rule.name}`}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* Add Subscription Modal */}
      <Modal
        open={subModalOpen}
        title="添加规则订阅 / 导入 JSON"
        subtitle="支持远程 URL、DNS JSON 规则包（domains/blacklist/whitelist/version）、GKD JSON5 或 Adblock 文本"
        onClose={() => setSubModalOpen(false)}
      >
        <form onSubmit={handleSubmitSub} className="space-y-4">
          <div className="inline-flex rounded-lg bg-[#e8efeb] p-1 dark:bg-[#16221b]">
            <button
              type="button"
              onClick={() => {
                setSubMode('url');
                setSubError(null);
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                subMode === 'url'
                  ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                  : 'text-[#52645a] dark:text-[#8ea397]'
              }`}
            >
              远程链接
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMode('paste');
                setSubError(null);
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                subMode === 'paste'
                  ? 'bg-white text-[#0f1b14] shadow-sm dark:bg-[#22352a] dark:text-[#ecf3ee]'
                  : 'text-[#52645a] dark:text-[#8ea397]'
              }`}
            >
              粘贴 JSON / 列表
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              订阅名称（可选）
            </label>
            <input
              type="text"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="留空则自动从内容或链接读取"
              className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          {subMode === 'url' ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
                订阅链接
              </label>
              <input
                type="url"
                value={subUrl}
                onChange={(e) => setSubUrl(e.target.value)}
                placeholder="https://example.com/ad-rules.json"
                className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
              />
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
                规则内容（支持 JSON/JSON5 版本号、domains/whitelist 字段或 Adblock 语法）
              </label>
              <textarea
                rows={8}
                value={subContent}
                onChange={(e) => setSubContent(e.target.value)}
                placeholder={`{\n  "name": "自定义广告规则包",\n  "version": "1.0.0",\n  "domains": ["||ads.example.com^", "tracker.example.org"],\n  "whitelist": ["ok.ads.example.com"]\n}`}
                className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
              />
            </div>
          )}

          {subError ? (
            <p className="text-xs text-[#dc2626] dark:text-[#f87171]">{subError}</p>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setSubModalOpen(false)}
              className="rounded-lg border border-[#d6e0da] bg-white px-4 py-2 text-xs font-medium text-[#2c3d33] hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#d2ded7]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={subSubmitting}
              className="rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-60"
            >
              {subSubmitting ? '正在拉取...' : '保存并加载规则'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Local Rule Modal */}
      <Modal
        open={ruleModalOpen}
        title={editingRuleId ? '编辑本地规则' : '添加本地规则'}
        subtitle="支持 DNS 广告域名规则、开屏广告选择器与应用内弹窗规则"
        onClose={() => setRuleModalOpen(false)}
      >
        <form onSubmit={handleSubmitRule} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              规则名称
            </label>
            <input
              type="text"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="例如：屏蔽广告 SDK 域名"
              className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              规则类型
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['dns', 'splash', 'popup'] as FilterType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setRuleType(t);
                    setRuleError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    ruleType === t
                      ? 'border-[#15803d] bg-[#e6f4ea] text-[#14532d] dark:border-[#22c55e] dark:bg-[#173323] dark:text-[#86efac]'
                      : 'border-[#d2ddd6] bg-white text-[#4c5e54] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#8ea397]'
                  }`}
                >
                  {getFilterTypeLabel(t)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              {ruleType === 'dns' ? '作用范围（可选）' : '目标应用包名（可选）'}
            </label>
            <input
              type="text"
              value={ruleTarget}
              onChange={(e) => setRuleTarget(e.target.value)}
              placeholder={
                ruleType === 'dns' ? '全局 DNS' : '例如 com.example.app（留空为全局）'
              }
              className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              {ruleType === 'dns' ? '匹配域名' : 'GKD 选择器表达式'}
            </label>
            <textarea
              rows={3}
              value={ruleExpression}
              onChange={(e) => {
                setRuleExpression(e.target.value);
                if (ruleError) setRuleError(null);
              }}
              placeholder={
                ruleType === 'dns'
                  ? '例如 *.ads.example.com 或 ||tracker.example.net^'
                  : '例如 [id="com.example:id/btn_skip"][clickable=true]'
              }
              className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          {ruleType === 'splash' ? (
            <div className="space-y-3 rounded-xl border border-[#e3ebe6] bg-[#f8fbf9] p-3.5 dark:border-[#1e2c24] dark:bg-[#0e1612]">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
                  规则精度（优先采用精确规则）
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRulePrecision('exact')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      rulePrecision === 'exact'
                        ? 'border-[#15803d] bg-[#e6f4ea] text-[#14532d] dark:border-[#22c55e] dark:bg-[#173323] dark:text-[#86efac]'
                        : 'border-[#d2ddd6] bg-white text-[#4c5e54] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#8ea397]'
                    }`}
                  >
                    精确规则（推荐）
                  </button>
                  <button
                    type="button"
                    onClick={() => setRulePrecision('fallback')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      rulePrecision === 'fallback'
                        ? 'border-[#b45309] bg-[#fef3c7] text-[#92400e] dark:border-[#f59e0b] dark:bg-[#352611] dark:text-[#fcd34d]'
                        : 'border-[#d2ddd6] bg-white text-[#4c5e54] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#8ea397]'
                    }`}
                  >
                    兜底规则（谨慎启用）
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
                  已知广告界面 Activity ID（可选，逗号分隔）
                </label>
                <input
                  type="text"
                  value={ruleActivityIds}
                  onChange={(e) => setRuleActivityIds(e.target.value)}
                  placeholder="例如 .ad.SplashActivity, com.example.AdLandingActivity"
                  className="w-full rounded-lg border border-[#d2ddd6] bg-white px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#111a15] dark:text-[#ecf3ee]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
                  界面广告标识文字（可选）
                </label>
                <input
                  type="text"
                  value={ruleAdKeyword}
                  onChange={(e) => setRuleAdKeyword(e.target.value)}
                  placeholder="例如：广告（仅当同屏包含该标识时才匹配关闭按钮）"
                  className="w-full rounded-lg border border-[#d2ddd6] bg-white px-3 py-2 text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#111a15] dark:text-[#ecf3ee]"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3b4d42] dark:text-[#a8bbb0]">
              规则说明（可选）
            </label>
            <input
              type="text"
              value={ruleDesc}
              onChange={(e) => setRuleDesc(e.target.value)}
              placeholder="补充适用版本或误触注意事项"
              className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          {ruleError ? (
            <p className="text-xs text-[#dc2626] dark:text-[#f87171]">{ruleError}</p>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              className="rounded-lg border border-[#d6e0da] bg-white px-4 py-2 text-xs font-medium text-[#2c3d33] hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#d2ded7]"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534]"
            >
              {editingRuleId ? '保存修改' : '添加规则'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'subscription' ? '删除规则订阅' : '删除本地规则'}
        description={`确定要删除「${deleteTarget?.name ?? ''}」吗？此操作无法撤销。`}
        confirmLabel="删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          if (deleteTarget.kind === 'subscription') {
            onDeleteSubscription(deleteTarget.id);
          } else {
            onDeleteLocalRule(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
