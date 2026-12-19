import React, { useState } from 'react';
import {
  BatteryCharging,
  Bell,
  ChevronRight,
  Download,
  Info,
  Monitor,
  Moon,
  Power,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ConfirmDialog, Modal, SectionHeader, Switch } from '../components/ui';
import type { NetworkRuntimeState } from '../core/protectionCoordinator';
import type { AppSettings, ThemeMode } from '../types/adblock';
import { formatDateTime } from '../utils/validators';

interface SettingsPageProps {
  settings: AppSettings;
  networkState: NetworkRuntimeState;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshAllSubscriptions: () => Promise<void>;
  onRunHealthCheck: () => void;
  onExportBackup: () => void;
  onResetAllData: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function SettingsPage({
  settings,
  networkState,
  onUpdateSettings,
  onRefreshAllSubscriptions,
  onRunHealthCheck,
  onExportBackup,
  onResetAllData,
  onNotify,
}: SettingsPageProps) {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [batteryOpen, setBatteryOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [checkingRules, setCheckingRules] = useState(false);

  const themeOptions: {
    id: ThemeMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'system', label: '跟随系统', icon: Monitor },
    { id: 'light', label: '浅色模式', icon: Sun },
    { id: 'dark', label: '深色模式', icon: Moon },
  ];

  const handleManualUpdate = async () => {
    setCheckingRules(true);
    await onRefreshAllSubscriptions();
    setCheckingRules(false);
  };

  return (
    <div className="space-y-6">
      {/* Startup, Notification Bar, Network Recovery */}
      <section className="space-y-3">
        <SectionHeader
          title="运行与系统整合"
          description="管理开机自启、通知栏状态、网络恢复与后台服务保活"
        />

        <div className="divide-y divide-[#eaf0ec] overflow-hidden rounded-2xl border border-[#dce6e0] bg-white dark:divide-[#1c2922] dark:border-[#1f2e26] dark:bg-[#111a15]">
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
                <Bell className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  通知栏运行状态
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  在首页顶部与 Android 常驻通知栏显示运行状态、今日拦截数与一键停止按钮
                </p>
              </div>
            </div>
            <Switch
              checked={settings.notificationBarEnabled}
              onChange={(next) => {
                onUpdateSettings({ notificationBarEnabled: next });
                onNotify(next ? '已开启通知栏运行状态显示' : '已隐藏通知栏运行状态条', 'info');
              }}
              label="通知栏运行状态开关"
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
                <Power className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  开机启动选项
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  设备重启后自动恢复保护状态（Android 端依赖 BootReceiver 与系统授权）
                </p>
              </div>
            </div>
            <Switch
              checked={settings.autoStartOnBoot}
              onChange={(next) => {
                onUpdateSettings({ autoStartOnBoot: next });
                onNotify(
                  next ? '已开启开机启动选项（待原生 BootReceiver 生效）' : '已关闭开机启动选项',
                  'info',
                );
              }}
              label="开机启动选项"
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  networkState.online
                    ? 'bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]'
                    : 'bg-[#fee2e2] text-[#dc2626] dark:bg-[#3a1818] dark:text-[#f87171]'
                }`}
              >
                {networkState.online ? (
                  <Wifi className="h-4 w-4" />
                ) : (
                  <WifiOff className="h-4 w-4" />
                )}
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  网络恢复机制
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  {networkState.online ? '当前在线' : '当前离线，等待恢复'} · 自动恢复次数{' '}
                  {networkState.recoveryCount}
                  {networkState.lastRecoveredAt
                    ? ` · 最近恢复 ${formatDateTime(networkState.lastRecoveredAt)}`
                    : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRunHealthCheck}
              className="shrink-0 whitespace-nowrap rounded-lg border border-[#d6e0da] bg-white px-3 py-1.5 text-xs font-medium text-[#2c3d33] hover:bg-[#f2f6f4] dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#d2ded7]"
            >
              检测状态
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eff3f1] text-[#64746b] dark:bg-[#1a241e] dark:text-[#8ea397]">
                <Server className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  原生后台服务状态
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  当前运行于 Web 端；Android VPN 与无障碍服务源码已就绪，需原生编译安装后启动
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-medium text-[#b45309] dark:text-[#fbbf24]">
              待原生授权
            </span>
          </div>
        </div>
      </section>

      {/* Rule Auto-Update & Battery Optimization */}
      <section className="space-y-3">
        <SectionHeader
          title="规则更新与电池优化"
          description="保持规则库及时同步，并了解系统省电策略对后台过滤的影响"
        />

        <div className="divide-y divide-[#eaf0ec] overflow-hidden rounded-2xl border border-[#dce6e0] bg-white dark:divide-[#1c2922] dark:border-[#1f2e26] dark:bg-[#111a15]">
          <div className="space-y-3 px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
                  <RefreshCw className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                    规则自动更新
                  </p>
                  <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                    联网时按周期检查远程订阅；更新失败自动保留上一有效版本
                  </p>
                </div>
              </div>
              <Switch
                checked={settings.autoUpdateSubscriptions}
                onChange={(next) =>
                  onUpdateSettings({ autoUpdateSubscriptions: next })
                }
                label="规则自动更新开关"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pl-12 text-xs text-[#52645a] dark:text-[#8ea397]">
              <div className="flex flex-wrap items-center gap-2">
                <span>检查间隔：</span>
                <select
                  value={settings.autoUpdateIntervalHours}
                  onChange={(e) =>
                    onUpdateSettings({ autoUpdateIntervalHours: Number(e.target.value) })
                  }
                  aria-label="规则自动更新间隔"
                  className="rounded-md border border-[#d2ddd6] bg-white px-2 py-1 text-xs text-[#0f1b14] dark:border-[#2a3b31] dark:bg-[#0d1511] dark:text-[#ecf3ee]"
                >
                  <option value={1}>每 1 小时</option>
                  <option value={6}>每 6 小时</option>
                  <option value={24}>每 24 小时</option>
                </select>
                <span>· 上次检查：{formatDateTime(settings.lastAutoUpdateCheckAt)}</span>
              </div>
              <button
                type="button"
                onClick={handleManualUpdate}
                disabled={checkingRules}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6e0da] bg-white px-3 py-1.5 text-xs font-medium text-[#15803d] hover:bg-[#f2faf4] disabled:opacity-60 dark:border-[#2a3b31] dark:bg-[#18241d] dark:text-[#4ade80]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingRules ? 'animate-spin' : ''}`} />
                <span>{checkingRules ? '检查中...' : '立即更新'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBatteryOpen(true)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#f8fbf9] dark:hover:bg-[#15201a]"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fef3c7] text-[#b45309] dark:bg-[#352611] dark:text-[#fbbf24]">
                <BatteryCharging className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  电池优化说明
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  了解 Android 省电模式与国产 ROM 后台限制对本地过滤服务的影响
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8f85]" />
          </button>
        </div>
      </section>

      {/* Appearance */}
      <section className="space-y-3">
        <SectionHeader title="外观显示" description="支持浅色模式、深色模式与跟随系统" />

        <div className="rounded-2xl border border-[#dce6e0] bg-white p-4 sm:p-5 dark:border-[#1f2e26] dark:bg-[#111a15]">
          <div className="grid grid-cols-3 gap-2.5">
            {themeOptions.map((option) => {
              const Icon = option.icon;
              const selected = settings.themeMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onUpdateSettings({ themeMode: option.id })}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border px-3 py-3.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#15803d] bg-[#e6f4ea] text-[#14532d] dark:border-[#22c55e] dark:bg-[#173323] dark:text-[#86efac]'
                      : 'border-[#dde5e0] bg-[#fbfdfb] text-[#4c5e54] hover:border-[#b9c9bf] dark:border-[#24342b] dark:bg-[#0d1511] dark:text-[#96aaa0]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Data Management */}
      <section className="space-y-3">
        <SectionHeader title="数据与备份" description="所有配置与规则均保存在本地设备" />

        <div className="divide-y divide-[#eaf0ec] overflow-hidden rounded-2xl border border-[#dce6e0] bg-white dark:divide-[#1c2922] dark:border-[#1f2e26] dark:bg-[#111a15]">
          <button
            type="button"
            onClick={onExportBackup}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#f8fbf9] dark:hover:bg-[#15201a]"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
                <Download className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  导出配置备份
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  导出全部设置、DNS 黑白名单、规则订阅与本地规则为 JSON 文件
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8f85]" />
          </button>

          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#fef2f2]/60 dark:hover:bg-[#2a1515]/50"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fee2e2] text-[#dc2626] dark:bg-[#3a1818] dark:text-[#f87171]">
                <RotateCcw className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#dc2626] dark:text-[#f87171]">
                  重置本地数据
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  清除全部自定义规则、黑白名单与设置项并恢复初始状态
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8f85]" />
          </button>
        </div>
      </section>

      {/* Privacy & About */}
      <section className="space-y-3">
        <SectionHeader title="说明与关于" />

        <div className="divide-y divide-[#eaf0ec] overflow-hidden rounded-2xl border border-[#dce6e0] bg-white dark:divide-[#1c2922] dark:border-[#1f2e26] dark:bg-[#111a15]">
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#f8fbf9] dark:hover:bg-[#15201a]"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  隐私说明
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  本地优先处理，不上传用户隐私与浏览记录
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8f85]" />
          </button>

          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#f8fbf9] dark:hover:bg-[#15201a]"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eff3f1] text-[#4c5e54] dark:bg-[#1a241e] dark:text-[#96aaa0]">
                <Info className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-[#0f1b14] dark:text-[#ecf3ee]">
                  关于应用
                </p>
                <p className="mt-0.5 text-xs text-[#52645a] dark:text-[#8ea397]">
                  全能广告拦截器 · 完整整合版 v1.0.0
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8f85]" />
          </button>
        </div>
      </section>

      {/* Battery Optimization Guide Modal */}
      <Modal
        open={batteryOpen}
        title="电池优化与后台保活说明"
        onClose={() => setBatteryOpen(false)}
      >
        <div className="space-y-3 text-xs leading-relaxed text-[#3b4d42] sm:text-sm dark:text-[#b2c4b9]">
          <p>
            本应用不会偷偷唤醒设备或进行高频后台扫描；本地 DNS 过滤与开屏辅助仅在系统事件到来时运行，整体耗电极低。
          </p>
          <p>
            若您在 Android 真机上遇到「锁屏一段时间后过滤失效」或「无障碍服务被系统关闭」，可将本应用加入电池优化白名单：
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>原生 Android / Pixel：应用信息 → 电池 → 选择「不受限制」。</li>
            <li>小米 / HyperOS：应用信息 → 省电策略 → 选择「无限制」，并在多任务界面锁定。</li>
            <li>OPPO / ColorOS：应用信息 → 耗电管理 → 开启「允许后台运行」。</li>
            <li>vivo / OriginOS：电池 → 后台耗电管理 → 选择「允许后台高耗电」。</li>
            <li>华为 / 荣耀：电池 → 应用启动管理 → 改为手动管理并保留「后台活动」。</li>
          </ul>
          <p className="text-[11px] text-[#6d7f75] dark:text-[#7c9286]">
            提示：关闭「电池优化」属于可选设置，您随时可以在系统设置中恢复默认省电策略，或一键关闭保护服务。
          </p>
        </div>
      </Modal>

      {/* Privacy Modal */}
      <Modal open={privacyOpen} title="隐私说明" onClose={() => setPrivacyOpen(false)}>
        <div className="space-y-3 text-xs leading-relaxed text-[#3b4d42] sm:text-sm dark:text-[#b2c4b9]">
          <p>
            <strong className="text-[#0f1b14] dark:text-[#ecf3ee]">1. 本地优先原则</strong>
            <br />
            拦截规则、DNS 黑白名单、授权应用范围及日志统计均仅保存在当前设备本地，不连接第三方远程 VPN，不上传浏览记录，不解密 HTTPS。
          </p>
          <p>
            <strong className="text-[#0f1b14] dark:text-[#ecf3ee]">2. 最小权限边界</strong>
            <br />
            无需 Root。本地 VPN 仅路由虚拟 DNS 地址；无障碍服务严格限定在您手动授权的应用包名范围内，默认采用手动确认模式。
          </p>
          <p>
            <strong className="text-[#0f1b14] dark:text-[#ecf3ee]">3. 外部网络请求</strong>
            <br />
            仅在您启用上游 DNS 解析、主动测试或触发规则订阅更新时，才会向您指定的地址发起网络请求。
          </p>
        </div>
      </Modal>

      {/* About Modal */}
      <Modal open={aboutOpen} title="关于全能广告拦截器" onClose={() => setAboutOpen(false)}>
        <div className="space-y-3 text-xs leading-relaxed text-[#3b4d42] sm:text-sm dark:text-[#b2c4b9]">
          <p>
            <span className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">产品名称：</span>
            全能广告拦截器
          </p>
          <p>
            <span className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">当前版本：</span>
            第五阶段完整整合版 v1.0.0
          </p>
          <p>
            <span className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">核心模块：</span>
            DNS 网络过滤引擎 + 开屏广告辅助识别引擎（手动确认优先）+ 广告规则管理引擎（支持 AdGuard / OISD 预设、版本回滚与冲突检测）。
          </p>
          <p>
            <span className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">运行说明：</span>
            原有 GKD Android/Kotlin/Compose 仓库文件已完整保留，并增量新增了 DNS VPN、规则管理、开屏无障碍与统一状态通知伴生模块。当前 Web 端提供完整配置、实测与统计报表能力，原生系统服务需在本地 Gradle 构建并上真机验证。
          </p>
          <p>
            <span className="font-semibold text-[#0f1b14] dark:text-[#ecf3ee]">开源许可：</span>
            GPL-3.0-only
          </p>
        </div>
      </Modal>

      {/* Reset Confirm */}
      <ConfirmDialog
        open={resetOpen}
        title="重置本地数据"
        description="确定要清空全部本地规则、规则订阅、DNS 黑白名单、授权范围与设置吗？此操作无法撤销。"
        confirmLabel="确认重置"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={() => {
          onResetAllData();
          setResetOpen(false);
        }}
      />
    </div>
  );
}
