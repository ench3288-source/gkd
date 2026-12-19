import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBlockedDnsResponse,
  buildDnsQueryPacket,
  decodeDomainName,
  DNS_RCODE_NOERROR,
  DNS_RCODE_NXDOMAIN,
  DNS_TYPE_A,
  DNS_TYPE_AAAA,
  parseDnsMessage,
  unwrapTcpDnsFrame,
  wrapTcpDnsFrame,
} from './dnsCodec.ts';
import { DnsRuleEngine, parseDomainRuleLine } from './dnsRuleEngine.ts';

test('encodes and decodes IPv4 A and IPv6 AAAA DNS query packets', () => {
  const queryA = buildDnsQueryPacket('Example.COM', 'A', 0x1234);
  const parsedA = parseDnsMessage(queryA);
  assert.equal(parsedA.id, 0x1234);
  assert.equal(parsedA.isResponse, false);
  assert.equal(parsedA.recursionDesired, true);
  assert.equal(parsedA.questions.length, 1);
  assert.equal(parsedA.questions[0].name, 'example.com');
  assert.equal(parsedA.questions[0].type, DNS_TYPE_A);

  const queryAAAA = buildDnsQueryPacket('ipv6.example.com', 'AAAA', 0xabcd);
  const parsedAAAA = parseDnsMessage(queryAAAA);
  assert.equal(parsedAAAA.id, 0xabcd);
  assert.equal(parsedAAAA.questions[0].type, DNS_TYPE_AAAA);
});

test('wraps and unwraps TCP DNS 2-byte length-prefixed frames', () => {
  const query = buildDnsQueryPacket('ads.example.com', 'A', 0x4242);
  const tcpFrame = wrapTcpDnsFrame(query);
  assert.equal(tcpFrame.length, query.length + 2);
  const unwrapped = unwrapTcpDnsFrame(tcpFrame);
  assert.deepEqual(unwrapped, query);
});

test('synthesizes valid blocked responses for A (0.0.0.0), AAAA (::), and NXDOMAIN', () => {
  const queryA = buildDnsQueryPacket('ad.test.com', 'A', 0x0055);
  const blockedA = buildBlockedDnsResponse(queryA, 'zero-ip', 120);
  const parsedA = parseDnsMessage(blockedA);
  assert.equal(parsedA.id, 0x0055);
  assert.equal(parsedA.isResponse, true);
  assert.equal(parsedA.rcode, DNS_RCODE_NOERROR);
  assert.equal(parsedA.answers.length, 1);
  assert.equal(parsedA.answers[0].data, '0.0.0.0');
  assert.equal(parsedA.answers[0].ttl, 120);

  const queryAAAA = buildDnsQueryPacket('ad.test.com', 'AAAA', 0x0056);
  const blockedAAAA = buildBlockedDnsResponse(queryAAAA, 'zero-ip', 60);
  const parsedAAAA = parseDnsMessage(blockedAAAA);
  assert.equal(parsedAAAA.answers.length, 1);
  assert.equal(parsedAAAA.answers[0].data, '::');

  const blockedNx = buildBlockedDnsResponse(queryA, 'nxdomain');
  const parsedNx = parseDnsMessage(blockedNx);
  assert.equal(parsedNx.rcode, DNS_RCODE_NXDOMAIN);
  assert.equal(parsedNx.answers.length, 0);
});

test('protects against malformed DNS compression pointer loops', () => {
  // Pointer at offset 12 pointing directly back to offset 12 (0xC0 0x0C)
  const loopPacket = new Uint8Array(14);
  loopPacket[12] = 0xc0;
  loopPacket[13] = 0x0c;
  assert.throws(() => decodeDomainName(loopPacket, 12), /loop/i);
});

test('parses wildcard, Adblock ||domain^, and hosts rule syntax', () => {
  assert.deepEqual(parseDomainRuleLine('||doubleclick.net^'), {
    pattern: 'doubleclick.net',
    isWildcard: true,
  });
  assert.deepEqual(parseDomainRuleLine('0.0.0.0 tracking.example.org'), {
    pattern: 'tracking.example.org',
    isWildcard: false,
  });
  assert.deepEqual(parseDomainRuleLine('*.ads.sample.cn'), {
    pattern: 'ads.sample.cn',
    isWildcard: true,
  });
  assert.equal(parseDomainRuleLine('! comment line'), null);
  assert.equal(parseDomainRuleLine('# hosts comment'), null);
});

test('enforces whitelist > blacklist > local rule > subscription priority', () => {
  const now = Date.now();
  const engine = new DnsRuleEngine(
    [
      { id: 'b1', domain: '*.ads.example.com', note: '广告子域', enabled: true, createdAt: now },
      { id: 'b2', domain: 'disabled.ads.com', note: '', enabled: false, createdAt: now },
    ],
    [
      { id: 'w1', domain: 'allow.ads.example.com', note: '业务放行', enabled: true, createdAt: now },
    ],
    [
      {
        id: 'l1',
        name: '拦截统计域名',
        type: 'dns',
        target: '全局 DNS',
        expression: 'metrics.app.test',
        description: '',
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      {
        id: 's1',
        name: '测试订阅',
        url: 'local://imported',
        version: 1,
        author: null,
        ruleCount: 2,
        groupCount: 1,
        enabled: true,
        lastUpdatedAt: now,
        lastError: null,
        sourceType: 'imported',
        rawPreview: '||sub-ad.example.net^\n@@||ok.sub-ad.example.net^',
      },
    ],
  );

  // Blocked by wildcard blacklist
  assert.equal(engine.match('banner.ads.example.com').decision, 'block');
  assert.equal(engine.match('banner.ads.example.com').source, 'blacklist');

  // Whitelist overrides wildcard blacklist
  assert.equal(engine.match('allow.ads.example.com').decision, 'allow');
  assert.equal(engine.match('allow.ads.example.com').source, 'whitelist');

  // Disabled blacklist entry must pass
  assert.equal(engine.match('disabled.ads.com').decision, 'pass');

  // Local DNS rule blocks exact match
  assert.equal(engine.match('metrics.app.test').decision, 'block');
  assert.equal(engine.match('metrics.app.test').source, 'local-rule');

  // Subscription Adblock rule & exception
  assert.equal(engine.match('track.sub-ad.example.net').decision, 'block');
  assert.equal(engine.match('ok.sub-ad.example.net').decision, 'allow');

  // Normal unrelated domain passes
  assert.equal(engine.match('www.example.com').decision, 'pass');
});
