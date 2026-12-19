export type AppTab =
  | 'home'
  | 'network'
  | 'splash'
  | 'rules'
  | 'logs'
  | 'settings';

export type ThemeMode = 'system' | 'light' | 'dark';

export type FilterType = 'dns' | 'splash' | 'popup';

export type SplashPrecision = 'exact' | 'fallback';

export type SplashExecutionMode = 'manual_confirm' | 'auto_skip';

export interface SplashNodeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SplashUiNode {
  id?: string;
  text?: string;
  desc?: string;
  className?: string;
  clickable?: boolean;
  enabled?: boolean;
  visibleToUser?: boolean;
  bounds?: SplashNodeBounds;
}

export interface SplashScreenEvent {
  packageName: string;
  activityId: string;
  elapsedSinceLaunchMs: number;
  nodes: SplashUiNode[];
  timestamp: number;
}

export interface PendingSplashConfirmation {
  id: string;
  ruleId: string;
  ruleName: string;
  precision: SplashPrecision;
  specificityScore: number;
  packageName: string;
  activityId: string;
  matchedSelector: string;
  matchedNode: SplashUiNode;
  nodeSummary: string;
  reason: string;
  verificationOnly: boolean;
  timestamp: number;
}

export interface DnsUpstreamPreset {
  id: string;
  name: string;
  protocol: 'DoH' | 'DoT' | 'UDP';
  endpoint: string;
  description: string;
}

export interface DnsListEntry {
  id: string;
  domain: string;
  note: string;
  enabled: boolean;
  createdAt: number;
}

export interface SubscriptionSnapshot {
  version: number | null;
  versionLabel: string | null;
  ruleCount: number;
  groupCount: number;
  dnsDomains: string[];
  dnsWhitelistDomains: string[];
  updatedAt: number;
}

export interface RuleSubscription {
  id: string;
  name: string;
  url: string;
  version: number | null;
  versionLabel?: string | null;
  author: string | null;
  ruleCount: number;
  groupCount: number;
  enabled: boolean;
  lastUpdatedAt: number | null;
  lastAttemptAt?: number | null;
  lastError: string | null;
  sourceType: 'remote' | 'imported';
  rawPreview?: string;
  dnsDomains?: string[];
  dnsWhitelistDomains?: string[];
  formatIssues?: string[];
  preservedPreviousVersion?: boolean;
  lastValidSnapshot?: SubscriptionSnapshot | null;
}

export interface LocalRule {
  id: string;
  name: string;
  type: FilterType;
  target: string; // package name (for splash/popup) or domain pattern (for dns)
  expression: string; // Selector expression for close button or DNS rule expression
  description: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  // Optional Phase 4 splash rule precision & safety metadata
  activityIds?: string[];
  adScreenKeyword?: string;
  precision?: SplashPrecision;
  tested?: boolean;
  lastTestedAt?: number | null;
  cooldownMs?: number;
  maxTriggersPerLaunch?: number;
}

export interface InterceptionLog {
  id: string;
  domain: string;
  appId?: string;
  appName?: string;
  activityId?: string;
  ruleName: string;
  filterType: FilterType;
  action: 'blocked' | 'allowed' | 'skipped';
  precision?: SplashPrecision;
  executionMode?: SplashExecutionMode;
  nodeSummary?: string;
  outcomeDetail?: string;
  verificationOnly?: boolean;
  timestamp: number;
}

export interface AppSettings {
  masterEnabled: boolean;
  dnsFilterEnabled: boolean;
  splashAdEnabled: boolean;
  splashMode: SplashExecutionMode;
  splashAuthorizedPackages: string[];
  splashAllowFallbackRules: boolean;
  splashTestedRulesOnly: boolean;
  splashWindowMs: number;
  splashCooldownMs: number;
  notificationBarEnabled: boolean;
  autoStartOnBoot: boolean;
  themeMode: ThemeMode;
  dnsUpstreamId: string;
  customDnsUpstream: string;
  autoUpdateSubscriptions: boolean;
  autoUpdateIntervalHours: number;
  lastAutoUpdateCheckAt: number | null;
}

export interface AdBlockStoreState {
  settings: AppSettings;
  dnsBlacklist: DnsListEntry[];
  dnsWhitelist: DnsListEntry[];
  subscriptions: RuleSubscription[];
  localRules: LocalRule[];
  logs: InterceptionLog[];
}

export const DNS_UPSTREAM_PRESETS: DnsUpstreamPreset[] = [
  {
    id: 'alidns-doh',
    name: '阿里公共 DNS',
    protocol: 'DoH',
    endpoint: 'https://dns.alidns.com/dns-query',
    description: '国内低延迟加密 DNS，支持 IPv4 / IPv6',
  },
  {
    id: 'dnspod-doh',
    name: '腾讯 DNSPod',
    protocol: 'DoH',
    endpoint: 'https://doh.pub/dns-query',
    description: '国内稳定加密 DNS 解析服务',
  },
  {
    id: 'cloudflare-doh',
    name: 'Cloudflare',
    protocol: 'DoH',
    endpoint: 'https://cloudflare-dns.com/dns-query',
    description: '注重隐私保护的全球加密解析服务',
  },
  {
    id: 'quad9-doh',
    name: 'Quad9',
    protocol: 'DoH',
    endpoint: 'https://dns.quad9.net/dns-query',
    description: '内置恶意域名过滤的加密 DNS 服务',
  },
  {
    id: 'custom',
    name: '自定义上游',
    protocol: 'DoH',
    endpoint: '',
    description: '手动填写 DoH / DoT / IP 上游地址',
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  masterEnabled: false,
  dnsFilterEnabled: false,
  splashAdEnabled: false,
  splashMode: 'manual_confirm',
  splashAuthorizedPackages: [],
  splashAllowFallbackRules: false,
  splashTestedRulesOnly: true,
  splashWindowMs: 5000,
  splashCooldownMs: 1500,
  notificationBarEnabled: true,
  autoStartOnBoot: false,
  themeMode: 'system',
  dnsUpstreamId: 'alidns-doh',
  customDnsUpstream: '',
  autoUpdateSubscriptions: false,
  autoUpdateIntervalHours: 24,
  lastAutoUpdateCheckAt: null,
};

export const INITIAL_STORE_STATE: AdBlockStoreState = {
  settings: DEFAULT_SETTINGS,
  dnsBlacklist: [],
  dnsWhitelist: [],
  subscriptions: [],
  localRules: [],
  logs: [],
};
