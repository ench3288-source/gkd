import React from 'react';
import {
  FileText,
  Home,
  Moon,
  ScrollText,
  Settings,
  Shield,
  Smartphone,
  Sun,
  Monitor,
  Globe,
} from 'lucide-react';
import type { AppTab, ThemeMode } from '../types/adblock';

interface NavItemConfig {
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'home', label: '首页', shortLabel: '首页', icon: Home },
  { id: 'network', label: '网络过滤', shortLabel: '网络', icon: Globe },
  { id: 'splash', label: '开屏广告', shortLabel: '开屏', icon: Smartphone },
  { id: 'rules', label: '规则中心', shortLabel: '规则', icon: FileText },
  { id: 'logs', label: '拦截日志', shortLabel: '日志', icon: ScrollText },
  { id: 'settings', label: '设置', shortLabel: '设置', icon: Settings },
];

const TAB_TITLES: Record<AppTab, string> = {
  home: '全能广告拦截器',
  network: '网络过滤',
  splash: '开屏广告',
  rules: '规则中心',
  logs: '拦截日志',
  settings: '设置',
};

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

export function BrandShieldIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5L4.5 5.6V11.3C4.5 16.05 7.7 20.43 12 21.75C16.3 20.43 19.5 16.05 19.5 11.3V5.6L12 2.5Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 12.1L11 14.3L15.4 9.9"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({
  activeTab,
  onSelectTab,
  themeMode,
  onCycleTheme,
  headerAction,
  children,
}: AppShellProps) {
  const themeLabel =
    themeMode === 'dark' ? '深色模式' : themeMode === 'light' ? '浅色模式' : '跟随系统';
  const ThemeIcon =
    themeMode === 'dark' ? Moon : themeMode === 'light' ? Sun : Monitor;

  return (
    <div className="min-h-screen bg-[#f5f8f6] text-[#0f1b14] dark:bg-[#0b120e] dark:text-[#ecf3ee]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col border-r border-[#e1e9e4] bg-white lg:flex dark:border-[#1d2b23] dark:bg-[#0f1713]">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#e9efeb] px-5 dark:border-[#1a2720]">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e6f4ea] text-[#15803d] dark:bg-[#173022] dark:text-[#4ade80]">
            <BrandShieldIcon className="h-5 w-5" />
          </span>
          <span className="whitespace-nowrap text-[15px] font-bold tracking-tight text-[#0f1b14] dark:text-[#ecf3ee]">
            全能广告拦截器
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center gap-3 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-[#e6f4ea] text-[#14532d] dark:bg-[#183324] dark:text-[#86efac]'
                    : 'text-[#4c5e54] hover:bg-[#f2f6f4] hover:text-[#0f1b14] dark:text-[#96aaa0] dark:hover:bg-[#16221b] dark:hover:text-[#ecf3ee]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#e9efeb] p-3 dark:border-[#1a2720]">
          <button
            type="button"
            onClick={onCycleTheme}
            className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium text-[#4c5e54] transition-colors hover:bg-[#f2f6f4] hover:text-[#0f1b14] dark:text-[#96aaa0] dark:hover:bg-[#16221b] dark:hover:text-[#ecf3ee]"
          >
            <span className="flex items-center gap-2.5">
              <ThemeIcon className="h-4 w-4" />
              <span>外观主题</span>
            </span>
            <span className="text-[#15803d] dark:text-[#4ade80]">{themeLabel}</span>
          </button>
          <p className="mt-2 px-3.5 text-[11px] text-[#6d7f75] dark:text-[#6d8377]">
            v1.0.0 完整整合版 · 免 Root
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-col lg:pl-[240px]">
        {/* Top Bar (Single row, clean contract) */}
        <header className="pt-safe sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#e1e9e4] bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:h-16 lg:px-8 dark:border-[#1d2b23] dark:bg-[#0f1713]/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e6f4ea] text-[#15803d] lg:hidden dark:bg-[#173022] dark:text-[#4ade80]">
              <Shield className="h-4 w-4" />
            </span>
            <h1 className="truncate whitespace-nowrap text-base font-semibold tracking-tight text-[#0f1b14] lg:text-lg dark:text-[#ecf3ee]">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerAction}
            <button
              type="button"
              onClick={onCycleTheme}
              aria-label={`切换主题（当前：${themeLabel}）`}
              title={`切换主题（当前：${themeLabel}）`}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4c5e54] transition-colors hover:bg-[#eff4f1] hover:text-[#0f1b14] lg:hidden dark:text-[#96aaa0] dark:hover:bg-[#1a2820] dark:hover:text-[#ecf3ee]"
            >
              <ThemeIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Scrollable Viewport */}
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
          {children}
        </main>
      </div>

      {/* Mobile Portrait Bottom Navigation (capped comfortably under 15% viewport height) */}
      <nav
        aria-label="底部导航"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[#e1e9e4] bg-white/95 backdrop-blur-md lg:hidden dark:border-[#1d2b23] dark:bg-[#0f1713]/95"
      >
        <div className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-[#15803d] dark:text-[#4ade80]'
                    : 'text-[#5b6d63] hover:text-[#0f1b14] dark:text-[#8ea397] dark:hover:text-[#ecf3ee]'
                }`}
              >
                <span
                  className={`flex h-6 w-10 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-[#e6f4ea] dark:bg-[#173022]' : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
