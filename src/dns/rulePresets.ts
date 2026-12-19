export interface RuleLibraryPreset {
  id: string;
  name: string;
  url: string;
  author: string;
  format: 'ABP / AdGuard DNS';
  description: string;
  recommended: boolean;
}

export const PRESET_RULE_LIBRARIES: RuleLibraryPreset[] = [
  {
    id: 'adguard-dns-filter',
    name: 'AdGuard DNS Filter',
    url: 'https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt',
    author: 'AdGuardTeam',
    format: 'ABP / AdGuard DNS',
    description: '综合广告、追踪器与恶意域名过滤规则库，适合全设备 DNS 过滤',
    recommended: true,
  },
  {
    id: 'oisd-small',
    name: 'OISD Small',
    url: 'https://small.oisd.nl/',
    author: 'OISD',
    format: 'ABP / AdGuard DNS',
    description: '轻量低误杀版本，主要针对常见广告域名，更适合手机端内存控制',
    recommended: true,
  },
  {
    id: 'oisd-big',
    name: 'OISD Big',
    url: 'https://big.oisd.nl/',
    author: 'OISD',
    format: 'ABP / AdGuard DNS',
    description: '完整版规则库，覆盖广告、追踪、遥测、钓鱼与恶意软件域名',
    recommended: false,
  },
];
