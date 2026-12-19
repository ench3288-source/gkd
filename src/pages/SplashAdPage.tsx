import { useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  FileText,
  FlaskConical,
  Lock,
  Plus,
  PowerOff,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import { EmptyState, SectionHeader, Switch } from '../components/ui';
import type {
  AppSettings,
  InterceptionLog,
  LocalRule,
  PendingSplashConfirmation,
  SplashScreenEvent,
  SplashUiNode,
} from '../types/adblock';
import { resolveRulePrecision, type SplashEvaluationResult } from '../splash/splashEngine';
import { formatDateTime } from '../utils/validators';

interface SplashAdPageProps {
  settings: AppSettings;
  localRules: LocalRule[];
  pendingSplash: PendingSplashConfirmation | null;
  stats: {
    localSplashRuleCount: number;
    enabledSplashRuleCount: number;
    exactSplashRuleCount: number;
    testedSplashRuleCount: number;
    splashSkippedReal: number;
    splashLogs: InterceptionLog[];
  };
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onStopServiceImmediately: () => void;
  onAddAuthorizedPackage: (pkg: string) => { ok: boolean; error?: string };
  onRemoveAuthorizedPackage: (pkg: string) => void;
  onMarkRuleTested: (id: string, tested: boolean) => void;
  onEvaluateVerification: (
    event: SplashScreenEvent,
    allowUntestedInTest?: boolean,
  ) => SplashEvaluationResult;
  onConfirmPending: () => void;
  onDismissPending: () => void;
  onOpenRules: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

const SAMPLE_NODES_JSON = JSON.stringify(
  [
    {
      id: 'com.demo.news:id/ad_badge',
      text: '广告',
      className: 'android.widget.TextView',
      clickable: false,
      enabled: true,
      visibleToUser: true,
      bounds: { left: 32, top: 88, right: 112, bottom: 132 },
    },
    {
      id: 'com.demo.news:id/btn_skip',
      text: '跳过 3s',
      className: 'android.widget.TextView',
      clickable: true,
      enabled: true,
      visibleToUser: true,
      bounds: { left: 880, top: 84, right: 1036, bottom: 148 },
    },
  ],
  null,
  2,
);

export function SplashAdPage({
  settings,
  localRules,
  pendingSplash,
  stats,
  onUpdateSettings,
  onStopServiceImmediately,
  onAddAuthorizedPackage,
  onRemoveAuthorizedPackage,
  onMarkRuleTested,
  onEvaluateVerification,
  onConfirmPending,
  onDismissPending,
  onOpenRules,
  onNotify,
}: SplashAdPageProps) {
  const [pkgInput, setPkgInput] = useState('');
  const [pkgError, setPkgError] = useState<string | null>(null);

  // Rule verification bench state (pure user-triggered evaluation, never fake background stats)
  const [testPkg, setTestPkg] = useState('');
  const [testActivity, setTestActivity] = useState('');
  const [testElapsedMs, setTestElapsedMs] = useState('800');
  const [testNodesText, setTestNodesText] = useState('');
  const [allowUntestedInTest, setAllowUntestedInTest] = useState(true);
  const [testError, setTestError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SplashEvaluationResult | null>(null);

  const splashRules = localRules.filter((r) => r.type === 'splash');

  const handleAddPackage = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddAuthorizedPackage(pkgInput);
    if (!res.ok) {
      setPkgError(res.error ?? '包名格式无效');
      return;
    }
    setPkgError(null);
    setPkgInput('');
  };

  const handleFillSampleScreen = () => {
    setTestPkg('com.demo.news');
    setTestActivity('com.demo.news.ad.SplashActivity');
    setTestElapsedMs('800');
    setTestNodesText(SAMPLE_NODES_JSON);
    setTestError(null);
    onNotify('已填入测试界面快照（仅用于规则验证，不计入真实拦截数）', 'info');
  };

  const handleRunVerification = (e: React.FormEvent) => {
    e.preventDefault();
    setTestError(null);
    if (!testPkg.trim()) {
      setTestError('请填写测试界面的应用包名');
      return;
    }
    let nodes: SplashUiNode[] = [];
    try {
      const parsed = JSON.parse(testNodesText.trim() || '[]') as unknown;
      if (!Array.isArray(parsed)) {
        setTestError('界面节点快照必须为 JSON 数组');
        return;
      }
      nodes = parsed as SplashUiNode[];
    } catch (err) {
      setTestError(`节点快照 JSON 语法错误：${err instanceof Error ? err.message : '无法解析'}`);
      return;
    }

    const elapsed = Number(testElapsedMs);
    if (!Number.isFinite(elapsed) || elapsed < 0) {
      setTestError('启动耗时必须为非负数字（毫秒）');
      return;
    }

    const result = onEvaluateVerification(
      {
        packageName: testPkg.trim(),
        activityId: testActivity.trim(),
        elapsedSinceLaunchMs: elapsed,
        nodes,
        timestamp: Date.now(),
      },
      allowUntestedInTest,
    );
    setLastResult(result);
  };

  return (
    <div className="space-y-6">
      {/* Service Control & Emergency Stop */}
      <section className="rounded-2xl border border-[#dce6e0] bg-white p-5 sm:p-6 dark:border-[#1f2e26] dark:bg-[#111a15]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                settings.splashAdEnabled
                  ? 'bg-[#e6f4ea] text-[#15803d] dark:bg-[#173323] dark:text-[#4ade80]'
                  : 'bg-[#eff3f1] text-[#64746b] dark:bg-[#1a241e] dark:text-[#7e9387]'
              }`}
            >
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-base font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                  开屏广告识别服务
                </h2>
                <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
                  ·
                </span>
                <span
                  className={`text-xs font-medium ${
                    settings.splashAdEnabled
                      ? 'text-[#15803d] dark:text-[#4ade80]'
                      : 'text-[#64746b] dark:text-[#8ea397]'
                  }`}
                >
                  {settings.splashAdEnabled
                    ? settings.splashMode === 'manual_confirm'
                      ? '已启用 · 手动确认模式'
                      : '已启用 · 自动跳过模式'
                    : '已关闭'}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#52645a] dark:text-[#8ea397]">
                参考 GKD 选择器思路独立实现安全匹配引擎（无 eval、无 ReDoS 正则），仅监听用户授权包名范围，优先采用精确规则。
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {settings.splashAdEnabled ? (
              <button
                type="button"
                onClick={onStopServiceImmediately}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-1.5 text-xs font-medium text-[#dc2626] transition-colors hover:bg-[#fee2e2] dark:border-[#7f1d1d] dark:bg-[#2a1212] dark:text-[#f87171] dark:hover:bg-[#3a1818]"
              >
                <PowerOff className="h-3.5 w-3.5" />
                <span>立即关闭服务</span>
              </button>
            ) : null}
            <Switch
              checked={settings.splashAdEnabled}
              onChange={(next) => {
                if (!next) {
                  onStopServiceImmediately();
                  return;
                }
                onUpdateSettings({ splashAdEnabled: true });
                onNotify('已开启开屏广告识别（原生端仍需授权无障碍服务与目标应用范围）', 'info');
              }}
              label="开屏广告识别服务开关"
            />
          </div>
        </div>

        {/* Execution Mode Selector */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#ebf0ed] pt-5 sm:grid-cols-2 dark:border-[#1c2922]">
          <button
            type="button"
            onClick={() => {
              onUpdateSettings({ splashMode: 'manual_confirm' });
              onNotify('已切换为手动确认模式（推荐）：命中后需您确认才会点击', 'success');
            }}
            className={`rounded-xl border p-3.5 text-left transition-colors ${
              settings.splashMode === 'manual_confirm'
                ? 'border-[#15803d] bg-[#f2faf4] dark:border-[#22c55e] dark:bg-[#13261b]'
                : 'border-[#dce6e0] bg-white hover:bg-[#f8fbf9] dark:border-[#1f2e26] dark:bg-[#0f1713] dark:hover:bg-[#15211b]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                手动确认模式（默认推荐）
              </span>
              {settings.splashMode === 'manual_confirm' ? (
                <ShieldCheck className="h-4 w-4 text-[#15803d] dark:text-[#4ade80]" />
              ) : null}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#52645a] dark:text-[#8ea397]">
              识别到已知广告界面与关闭按钮后先展示节点详情，经您确认才执行点击。
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onUpdateSettings({ splashMode: 'auto_skip' });
              onNotify('已切换为自动跳过模式：仅对符合安全策略的精确/已测试规则生效', 'warning');
            }}
            className={`rounded-xl border p-3.5 text-left transition-colors ${
              settings.splashMode === 'auto_skip'
                ? 'border-[#d97706] bg-[#fffbeb] dark:border-[#f59e0b] dark:bg-[#2a1f0b]'
                : 'border-[#dce6e0] bg-white hover:bg-[#f8fbf9] dark:border-[#1f2e26] dark:bg-[#0f1713] dark:hover:bg-[#15211b]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">
                自动跳过模式
              </span>
              {settings.splashMode === 'auto_skip' ? (
                <ShieldAlert className="h-4 w-4 text-[#d97706] dark:text-[#fbbf24]" />
              ) : null}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#52645a] dark:text-[#8ea397]">
              在开屏时间窗与冷却限制内自动点击跳过按钮，可随时一键关闭服务。
            </p>
          </button>
        </div>

        {/* Safety Policies */}
        <div className="mt-4 space-y-3 border-t border-[#ebf0ed] pt-4 dark:border-[#1c2922]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                仅允许精确规则（禁用通用兜底规则）
              </p>
              <p className="mt-0.5 text-[11px] text-[#5c6e64] dark:text-[#8ea397]">
                要求绑定具体包名及界面/控件 ID，避免误触应用内普通按钮
              </p>
            </div>
            <Switch
              checked={!settings.splashAllowFallbackRules}
              onChange={(exactOnly) =>
                onUpdateSettings({ splashAllowFallbackRules: !exactOnly })
              }
              label="仅允许精确规则"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                仅执行经过测试的规则
              </p>
              <p className="mt-0.5 text-[11px] text-[#5c6e64] dark:text-[#8ea397]">
                未完成验证测试的新增规则不会参与自动跳过
              </p>
            </div>
            <Switch
              checked={settings.splashTestedRulesOnly}
              onChange={(next) => onUpdateSettings({ splashTestedRulesOnly: next })}
              label="仅执行经过测试的规则"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[11px] text-[#52645a] dark:text-[#8ea397]">
            <label className="inline-flex items-center gap-1.5">
              <span>开屏检测窗口</span>
              <select
                value={settings.splashWindowMs}
                onChange={(e) =>
                  onUpdateSettings({ splashWindowMs: Number(e.target.value) })
                }
                aria-label="开屏检测窗口时长"
                className="rounded-md border border-[#d2ddd6] bg-white px-2 py-1 text-[11px] text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
              >
                <option value={3000}>3 秒</option>
                <option value={5000}>5 秒</option>
                <option value={8000}>8 秒</option>
                <option value={10000}>10 秒</option>
              </select>
            </label>
            <span aria-hidden="true" className="text-[#c5d1ca] dark:text-[#33463b]">
              ·
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span>同规则冷却时间</span>
              <select
                value={settings.splashCooldownMs}
                onChange={(e) =>
                  onUpdateSettings({ splashCooldownMs: Number(e.target.value) })
                }
                aria-label="同规则冷却时间"
                className="rounded-md border border-[#d2ddd6] bg-white px-2 py-1 text-[11px] text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
              >
                <option value={1000}>1 秒</option>
                <option value={1500}>1.5 秒</option>
                <option value={3000}>3 秒</option>
                <option value={5000}>5 秒</option>
              </select>
            </label>
          </div>
        </div>
      </section>

      {/* Pending Manual Confirmation Card */}
      {pendingSplash ? (
        <section className="rounded-2xl border-2 border-[#15803d] bg-[#f2faf4] p-5 dark:border-[#22c55e] dark:bg-[#12261a]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#14532d] dark:text-[#86efac]">
              待手动确认：识别到开屏广告关闭按钮
            </h3>
            <span className="text-xs font-medium text-[#15803d] dark:text-[#4ade80]">
              {pendingSplash.precision === 'exact' ? '精确规则' : '兜底规则'} · 权重{' '}
              {pendingSplash.specificityScore}
            </span>
          </div>
          <div className="mt-3 space-y-1.5 text-xs text-[#284234] dark:text-[#cde3d5]">
            <p>
              目标应用：<span className="font-mono font-medium">{pendingSplash.packageName}</span>
              {pendingSplash.activityId ? ` · ${pendingSplash.activityId}` : ''}
            </p>
            <p>命中规则：{pendingSplash.ruleName}</p>
            <p>
              关闭按钮：<span className="font-mono">{pendingSplash.nodeSummary}</span>
            </p>
            <p className="text-[11px] text-[#4b6957] dark:text-[#9cb8a6]">
              匹配依据：{pendingSplash.reason}（Web 验证模式，不点击真实手机屏幕）
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onConfirmPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>确认跳过并记录</span>
            </button>
            <button
              type="button"
              onClick={onDismissPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#b9d4c2] bg-white px-4 py-2 text-xs font-medium text-[#2c3d33] transition-colors hover:bg-[#eef5f0] dark:border-[#2a4234] dark:bg-[#17281e] dark:text-[#d2ded7]"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>忽略本次</span>
            </button>
          </div>
        </section>
      ) : null}

      {/* Authorized Package Scope */}
      <section className="space-y-3">
        <SectionHeader
          title="用户授权监测范围"
          description="无障碍服务严格忽略未授权应用的任何界面事件，避免越权读取隐私界面"
        />

        <div className="rounded-xl border border-[#dce6e0] bg-white p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <form onSubmit={handleAddPackage} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={pkgInput}
              onChange={(e) => {
                setPkgInput(e.target.value);
                if (pkgError) setPkgError(null);
              }}
              placeholder="输入允许监测的应用包名，例如 com.demo.news"
              aria-label="授权应用包名"
              className="flex-1 rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加授权</span>
            </button>
          </form>
          {pkgError ? (
            <p className="mt-2 text-xs text-[#dc2626] dark:text-[#f87171]">{pkgError}</p>
          ) : null}

          {settings.splashAuthorizedPackages.length === 0 ? (
            <p className="mt-3 text-xs text-[#b45309] dark:text-[#fbbf24]">
              当前授权列表为空：服务将忽略所有应用的界面事件，请先添加需要处理开屏广告的应用包名。
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
              {settings.splashAuthorizedPackages.map((pkg) => (
                <li key={pkg} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <span className="font-mono text-[#0f1b14] dark:text-[#ecf3ee]">{pkg}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveAuthorizedPackage(pkg)}
                    aria-label={`移除授权应用 ${pkg}`}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#6d7f75] transition-colors hover:bg-[#fee2e2] hover:text-[#dc2626] dark:text-[#8ea397] dark:hover:bg-[#3a1818] dark:hover:text-[#f87171]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>移除</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Rule Overview */}
      <section className="space-y-3">
        <SectionHeader
          title="规则概况"
          description="数据直接来源于规则中心，精确规则在匹配排序中始终优先于兜底规则"
        />

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">本地开屏规则</p>
            <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#0f1b14] dark:text-[#ecf3ee]">
              {stats.localSplashRuleCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">精确规则</p>
            <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#15803d] dark:text-[#4ade80]">
              {stats.exactSplashRuleCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">已测试规则</p>
            <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#0f1b14] dark:text-[#ecf3ee]">
              {stats.testedSplashRuleCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#dce6e0] bg-white p-4 dark:border-[#1f2e26] dark:bg-[#111a15]">
            <p className="text-xs text-[#586b60] dark:text-[#8ea397]">真实无障碍跳过</p>
            <p className="tabular-nums mt-1.5 text-2xl font-bold text-[#0f1b14] dark:text-[#ecf3ee]">
              {stats.splashSkippedReal}
            </p>
          </div>
        </div>

        {splashRules.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
            <ul className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
              {splashRules.map((rule) => {
                const precision = resolveRulePrecision(rule);
                return (
                  <li
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                        {rule.name}{' '}
                        <span className="font-normal text-[#6d7f75] dark:text-[#8ea397]">
                          · {precision === 'exact' ? '精确规则' : '兜底规则'} · {rule.target}
                        </span>
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[#52645a] dark:text-[#8ea397]">
                        {rule.expression}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onMarkRuleTested(rule.id, !rule.tested)}
                      className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        rule.tested
                          ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d] dark:border-[#166534] dark:bg-[#12261a] dark:text-[#4ade80]'
                          : 'border-[#d2ddd6] bg-white text-[#52645a] hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#8ea397]'
                      }`}
                    >
                      {rule.tested ? '已通过测试' : '标记为已测试'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onOpenRules}
          className="group flex w-full items-center justify-between gap-4 rounded-xl border border-[#dce6e0] bg-white px-5 py-4 text-left transition-colors hover:border-[#16a34a]/50 hover:bg-[#fbfdfb] dark:border-[#1f2e26] dark:bg-[#111a15] dark:hover:border-[#22c55e]/40 dark:hover:bg-[#14201a]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                规则管理入口
              </p>
              <p className="text-xs text-[#52645a] dark:text-[#8ea397]">
                配置精确开屏规则（包名、广告 Activity、标识词、关闭按钮选择器）
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[#7d8f85] transition-transform group-hover:translate-x-0.5 dark:text-[#6f8579]" />
        </button>
      </section>

      {/* Rule Verification Bench */}
      <section className="space-y-3">
        <SectionHeader
          title="规则识别验证台"
          description="运行真实匹配引擎验证规则精度、授权范围、冷却期与手动确认流程（验证记录不会计入首页真实拦截数）"
        />

        <form
          onSubmit={handleRunVerification}
          className="space-y-3 rounded-xl border border-[#dce6e0] bg-white p-5 dark:border-[#1f2e26] dark:bg-[#111a15]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
              <FlaskConical className="h-4 w-4 text-[#15803d] dark:text-[#4ade80]" />
              <span>输入待测界面事件快照</span>
            </span>
            <button
              type="button"
              onClick={handleFillSampleScreen}
              className="rounded-md border border-[#d2ddd6] bg-[#f8fbf9] px-2.5 py-1 text-[11px] font-medium text-[#2c3d33] hover:bg-[#edf4f0] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#cde0d4]"
            >
              填入示例界面快照
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={testPkg}
              onChange={(e) => setTestPkg(e.target.value)}
              placeholder="应用包名，如 com.demo.news"
              aria-label="测试应用包名"
              className="rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
            <input
              type="text"
              value={testActivity}
              onChange={(e) => setTestActivity(e.target.value)}
              placeholder="Activity ID，如 .ad.SplashActivity"
              aria-label="测试 Activity ID"
              className="rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
            <input
              type="number"
              min={0}
              value={testElapsedMs}
              onChange={(e) => setTestElapsedMs(e.target.value)}
              placeholder="启动耗时 (ms)"
              aria-label="启动耗时毫秒"
              className="rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
            />
          </div>

          <textarea
            rows={5}
            value={testNodesText}
            onChange={(e) => setTestNodesText(e.target.value)}
            placeholder='节点 JSON 数组，例如 [{"id":"com.demo.news:id/btn_skip","text":"跳过 3s","clickable":true}]'
            aria-label="界面节点快照 JSON"
            className="w-full rounded-lg border border-[#d2ddd6] bg-[#fbfdfb] px-3 py-2 font-mono text-[11px] text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#52645a] dark:text-[#8ea397]">
              <input
                type="checkbox"
                checked={allowUntestedInTest}
                onChange={(e) => setAllowUntestedInTest(e.target.checked)}
                className="rounded border-[#b7c7be] text-[#15803d]"
              />
              <span>验证时允许测试尚未标记的规则</span>
            </label>
            <button
              type="submit"
              className="rounded-lg bg-[#15803d] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#166534]"
            >
              执行识别验证
            </button>
          </div>

          {testError ? (
            <p className="text-xs text-[#dc2626] dark:text-[#f87171]">{testError}</p>
          ) : null}

          {lastResult ? (
            <div className="rounded-lg bg-[#f4f8f5] px-3.5 py-2.5 text-xs text-[#284234] dark:bg-[#0d1511] dark:text-[#c7ded0]">
              <span className="font-medium">验证结果：</span>
              {lastResult.reason}
            </div>
          ) : null}
        </form>
      </section>

      {/* Execution Logs */}
      <section className="space-y-3">
        <SectionHeader
          title="执行记录"
          description="记录每次开屏规则评估与跳过/忽略结果（明确区分规则验证与真实无障碍执行）"
        />

        {stats.splashLogs.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-5 w-5" />}
            title="暂无开屏执行记录"
            description="在上方运行规则验证，或在 Android 原生端授权无障碍服务后，每次匹配与用户决策都会如实记录在此。"
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#dce6e0] bg-white dark:border-[#1f2e26] dark:bg-[#111a15]">
            <ul className="divide-y divide-[#eaf0ec] dark:divide-[#1c2922]">
              {stats.splashLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                      {log.appName || log.appId || log.domain}
                      {log.activityId ? ` · ${log.activityId}` : ''}
                    </p>
                    <p className="mt-0.5 text-[#52645a] dark:text-[#8ea397]">
                      {log.ruleName}
                      {log.precision ? ` · ${log.precision === 'exact' ? '精确' : '兜底'}` : ''}
                      {log.executionMode
                        ? ` · ${log.executionMode === 'manual_confirm' ? '手动确认' : '自动跳过'}`
                        : ''}
                      {' · '}
                      <span
                        className={
                          log.action === 'skipped'
                            ? 'font-medium text-[#15803d] dark:text-[#4ade80]'
                            : 'text-[#64746b] dark:text-[#8ea397]'
                        }
                      >
                        {log.action === 'skipped' ? '已跳过' : '未跳过/已忽略'}
                      </span>
                      {log.verificationOnly ? ' · 规则验证' : ' · 真实无障碍'}
                    </p>
                    {log.outcomeDetail ? (
                      <p className="mt-0.5 text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                        {log.outcomeDetail}
                      </p>
                    ) : null}
                  </div>
                  <span className="tabular-nums shrink-0 font-mono text-[11px] text-[#6d7f75] dark:text-[#6f8579]">
                    {formatDateTime(log.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Native Accessibility Status & Architecture Note */}
      <div className="flex items-start gap-3 rounded-xl bg-[#f4f8f5] px-4 py-3.5 text-xs text-[#44574c] dark:bg-[#16221b] dark:text-[#98ada1]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309] dark:text-[#fbbf24]" />
        <p className="leading-relaxed">
          原生无障碍服务状态：当前处于 Web 预览环境，无法直接调用 Android{' '}
          <code className="font-mono">AccessibilityService</code>。项目已同步新增独立的{' '}
          <code className="font-mono">SplashAdAccessibilityService.kt</code> 与{' '}
          <code className="font-mono">SplashRuleEngine.kt</code>（仅监听授权包名、支持手动确认通知与一键停用），需在本地 Gradle 构建并上真机授权验证。
        </p>
      </div>
    </div>
  );
}
