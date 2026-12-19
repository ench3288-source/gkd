import {
  buildBlockedDnsResponse,
  buildDnsQueryPacket,
  type DnsBlockMode,
  type DnsRecordType,
  type DnsTransport,
  packetToHexPreview,
  parseDnsMessage,
  recordTypeToCode,
  toBase64Url,
  wrapTcpDnsFrame,
} from './dnsCodec';
import { DnsRuleEngine, type DnsMatchResult } from './dnsRuleEngine';

export interface DnsQueryOutcome {
  domain: string;
  recordType: DnsRecordType;
  transport: DnsTransport;
  action: 'blocked' | 'allowed';
  matchResult: DnsMatchResult;
  answers: string[];
  upstreamUsed: string | null;
  latencyMs: number;
  queryPacketHex: string;
  responsePacketHex: string | null;
  error: string | null;
  timedOut: boolean;
  timestamp: number;
}

interface DohJsonResponse {
  Status?: number;
  Answer?: Array<{ name?: string; type?: number; TTL?: number; data?: string }>;
}

function getJsonDohEndpoint(upstreamId: string, customUpstream: string): {
  mode: 'json' | 'wire';
  url: string;
  label: string;
} {
  switch (upstreamId) {
    case 'alidns-doh':
      return {
        mode: 'json',
        url: 'https://dns.alidns.com/resolve',
        label: '阿里公共 DNS (DoH JSON)',
      };
    case 'dnspod-doh':
      return {
        mode: 'json',
        url: 'https://doh.pub/resolve',
        label: '腾讯 DNSPod (DoH JSON)',
      };
    case 'cloudflare-doh':
      return {
        mode: 'json',
        url: 'https://cloudflare-dns.com/dns-query',
        label: 'Cloudflare (DoH JSON)',
      };
    case 'quad9-doh':
      return {
        mode: 'wire',
        url: 'https://dns.quad9.net/dns-query',
        label: 'Quad9 (DoH RFC 8484)',
      };
    default: {
      const cleaned = customUpstream.trim();
      return {
        mode: 'wire',
        url: cleaned.startsWith('http') ? cleaned : `https://${cleaned}/dns-query`,
        label: `自定义上游 (${cleaned || '未配置'})`,
      };
    }
  }
}

export async function executeDnsQuery(params: {
  domain: string;
  recordType: DnsRecordType;
  transport: DnsTransport;
  blockMode: DnsBlockMode;
  upstreamId: string;
  customUpstream: string;
  timeoutMs?: number;
  engine: DnsRuleEngine;
}): Promise<DnsQueryOutcome> {
  const {
    domain,
    recordType,
    transport,
    blockMode,
    upstreamId,
    customUpstream,
    timeoutMs = 5000,
    engine,
  } = params;

  const cleanDomain = domain.trim().toLowerCase().replace(/\.+$/, '');
  const startedAt = performance.now();

  const rawQuery = buildDnsQueryPacket(cleanDomain, recordType);
  const framedQuery = transport === 'TCP' ? wrapTcpDnsFrame(rawQuery) : rawQuery;
  const queryPacketHex = packetToHexPreview(framedQuery);

  // Step 1: Consult local rule engine (whitelist > blacklist > local > subscription)
  const matchResult = engine.match(cleanDomain);
  if (matchResult.decision === 'block') {
    const rawBlocked = buildBlockedDnsResponse(rawQuery, blockMode, 60);
    const framedBlocked = transport === 'TCP' ? wrapTcpDnsFrame(rawBlocked) : rawBlocked;
    const parsedBlocked = parseDnsMessage(rawBlocked);
    const answers =
      parsedBlocked.answers.length > 0
        ? parsedBlocked.answers.map((a) => `${a.data} (TTL ${a.ttl}s)`)
        : ['NXDOMAIN (域名被规则拦截)'];

    return {
      domain: cleanDomain,
      recordType,
      transport,
      action: 'blocked',
      matchResult,
      answers,
      upstreamUsed: null,
      latencyMs: Math.max(0.1, Math.round((performance.now() - startedAt) * 10) / 10),
      queryPacketHex,
      responsePacketHex: packetToHexPreview(framedBlocked),
      error: null,
      timedOut: false,
      timestamp: Date.now(),
    };
  }

  // Step 2: Allowed or unmatched -> forward to user-configured DoH upstream with timeout
  const upstream = getJsonDohEndpoint(upstreamId, customUpstream);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let answers: string[] = [];
    let responsePacketHex: string | null = null;

    if (upstream.mode === 'json') {
      const url = `${upstream.url}?name=${encodeURIComponent(cleanDomain)}&type=${recordTypeToCode(recordType)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/dns-json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`上游 DNS 返回 HTTP ${res.status}`);
      }
      const json = (await res.json()) as DohJsonResponse;
      if (json.Status === 3) {
        answers = ['NXDOMAIN (上游无此记录)'];
      } else if (Array.isArray(json.Answer) && json.Answer.length > 0) {
        answers = json.Answer.map((a) => `${a.data ?? ''} (TTL ${a.TTL ?? 0}s)`);
      } else {
        answers = ['NOERROR (无对应 IP 记录)'];
      }
    } else {
      // RFC 8484 wire-format DNS-over-HTTPS GET
      const encoded = toBase64Url(rawQuery);
      const url = `${upstream.url}${upstream.url.includes('?') ? '&' : '?'}dns=${encoded}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/dns-message' },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`上游 DoH 返回 HTTP ${res.status}`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      const framedResp = transport === 'TCP' ? wrapTcpDnsFrame(buf) : buf;
      responsePacketHex = packetToHexPreview(framedResp);
      const parsed = parseDnsMessage(buf);
      if (parsed.rcode === 3) {
        answers = ['NXDOMAIN (上游无此记录)'];
      } else if (parsed.answers.length > 0) {
        answers = parsed.answers.map((a) => `${a.data} (TTL ${a.ttl}s)`);
      } else {
        answers = ['NOERROR (无对应 IP 记录)'];
      }
    }

    return {
      domain: cleanDomain,
      recordType,
      transport,
      action: 'allowed',
      matchResult,
      answers,
      upstreamUsed: upstream.label,
      latencyMs: Math.round(performance.now() - startedAt),
      queryPacketHex,
      responsePacketHex,
      error: null,
      timedOut: false,
      timestamp: Date.now(),
    };
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'AbortError';
    const message = timedOut
      ? `上游 DNS 请求超时（>${timeoutMs}ms）`
      : err instanceof Error
        ? `上游转发失败（可能是浏览器跨域或网络限制）：${err.message}`
        : '上游 DNS 请求失败';

    return {
      domain: cleanDomain,
      recordType,
      transport,
      action: 'allowed',
      matchResult,
      answers: [],
      upstreamUsed: upstream.label,
      latencyMs: Math.round(performance.now() - startedAt),
      queryPacketHex,
      responsePacketHex: null,
      error: message,
      timedOut,
      timestamp: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}
