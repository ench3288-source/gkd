export const DNS_TYPE_A = 1;
export const DNS_TYPE_AAAA = 28;
export const DNS_TYPE_CNAME = 5;
export const DNS_CLASS_IN = 1;

export const DNS_RCODE_NOERROR = 0;
export const DNS_RCODE_FORMERR = 1;
export const DNS_RCODE_SERVFAIL = 2;
export const DNS_RCODE_NXDOMAIN = 3;
export const DNS_RCODE_REFUSED = 5;

export type DnsRecordType = 'A' | 'AAAA';
export type DnsTransport = 'UDP' | 'TCP';
export type DnsBlockMode = 'zero-ip' | 'nxdomain';

export interface DnsQuestion {
  name: string;
  type: number;
  qclass: number;
}

export interface DnsAnswer {
  name: string;
  type: number;
  ttl: number;
  data: string;
}

export interface DnsMessage {
  id: number;
  isResponse: boolean;
  opcode: number;
  authoritative: boolean;
  truncated: boolean;
  recursionDesired: boolean;
  recursionAvailable: boolean;
  rcode: number;
  questions: DnsQuestion[];
  answers: DnsAnswer[];
}

export function recordTypeToCode(type: DnsRecordType): number {
  return type === 'AAAA' ? DNS_TYPE_AAAA : DNS_TYPE_A;
}

export function codeToRecordType(code: number): string {
  switch (code) {
    case DNS_TYPE_A:
      return 'A';
    case DNS_TYPE_AAAA:
      return 'AAAA';
    case DNS_TYPE_CNAME:
      return 'CNAME';
    default:
      return `TYPE${code}`;
  }
}

export function encodeDomainName(domain: string): Uint8Array {
  const clean = domain.trim().toLowerCase().replace(/\.+$/, '');
  if (!clean) return new Uint8Array([0]);
  const labels = clean.split('.');
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (const label of labels) {
    const encoded = encoder.encode(label);
    if (encoded.length === 0 || encoded.length > 63) {
      throw new Error(`Invalid DNS label length for "${label}"`);
    }
    bytes.push(encoded.length);
    for (const b of encoded) bytes.push(b);
  }
  bytes.push(0);
  return new Uint8Array(bytes);
}

/**
 * Decodes an RFC 1035 domain name starting at `offset` with compression pointer
 * loop protection (max 16 pointer jumps).
 */
export function decodeDomainName(
  packet: Uint8Array,
  offset: number,
): { name: string; nextOffset: number } {
  const decoder = new TextDecoder();
  const labels: string[] = [];
  let cursor = offset;
  let nextOffset = -1;
  let jumps = 0;

  while (cursor < packet.length) {
    const len = packet[cursor];
    if (len === 0) {
      if (nextOffset === -1) nextOffset = cursor + 1;
      break;
    }

    // Compression pointer (top two bits set: 11xxxxxx)
    if ((len & 0xc0) === 0xc0) {
      if (cursor + 1 >= packet.length) {
        throw new Error('Truncated DNS compression pointer');
      }
      jumps += 1;
      if (jumps > 16) {
        throw new Error('DNS compression pointer loop detected');
      }
      const ptr = ((len & 0x3f) << 8) | packet[cursor + 1];
      if (ptr >= packet.length) {
        throw new Error('DNS compression pointer out of bounds');
      }
      if (nextOffset === -1) nextOffset = cursor + 2;
      cursor = ptr;
      continue;
    }

    if (len > 63 || cursor + 1 + len > packet.length) {
      throw new Error('Malformed DNS label in packet');
    }
    labels.push(decoder.decode(packet.subarray(cursor + 1, cursor + 1 + len)));
    cursor += 1 + len;
  }

  if (nextOffset === -1) {
    throw new Error('Unterminated DNS domain name');
  }
  return { name: labels.join('.').toLowerCase(), nextOffset };
}

export function buildDnsQueryPacket(
  domain: string,
  type: DnsRecordType,
  id: number = Math.floor(Math.random() * 0xffff),
): Uint8Array {
  const qname = encodeDomainName(domain);
  const packet = new Uint8Array(12 + qname.length + 4);
  const view = new DataView(packet.buffer);

  view.setUint16(0, id & 0xffff, false);
  view.setUint16(2, 0x0100, false); // RD = 1 (recursion desired)
  view.setUint16(4, 1, false); // QDCOUNT = 1
  view.setUint16(6, 0, false); // ANCOUNT
  view.setUint16(8, 0, false); // NSCOUNT
  view.setUint16(10, 0, false); // ARCOUNT

  packet.set(qname, 12);
  const tailOffset = 12 + qname.length;
  view.setUint16(tailOffset, recordTypeToCode(type), false);
  view.setUint16(tailOffset + 2, DNS_CLASS_IN, false);

  return packet;
}

export function wrapTcpDnsFrame(dnsPayload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(2 + dnsPayload.length);
  const view = new DataView(frame.buffer);
  view.setUint16(0, dnsPayload.length, false);
  frame.set(dnsPayload, 2);
  return frame;
}

export function unwrapTcpDnsFrame(frame: Uint8Array): Uint8Array {
  if (frame.length < 2) {
    throw new Error('TCP DNS frame too short');
  }
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const expectedLength = view.getUint16(0, false);
  if (frame.length - 2 < expectedLength) {
    throw new Error('Incomplete TCP DNS frame payload');
  }
  return frame.subarray(2, 2 + expectedLength);
}

/**
 * Synthesizes a valid RFC 1035 blocked response packet for an intercepted query.
 * - `zero-ip`: returns 0.0.0.0 for A queries, :: for AAAA queries, or NXDOMAIN for other types.
 * - `nxdomain`: returns RCODE=3 (NXDOMAIN).
 */
export function buildBlockedDnsResponse(
  queryPacket: Uint8Array,
  mode: DnsBlockMode = 'zero-ip',
  ttlSeconds = 60,
): Uint8Array {
  const parsed = parseDnsMessage(queryPacket);
  const question = parsed.questions[0];
  if (!question) {
    throw new Error('Cannot synthesize blocked response without a question section');
  }

  const qname = encodeDomainName(question.name);
  const isZeroA = mode === 'zero-ip' && question.type === DNS_TYPE_A;
  const isZeroAAAA = mode === 'zero-ip' && question.type === DNS_TYPE_AAAA;
  const returnAnswer = isZeroA || isZeroAAAA;
  const rdataLength = isZeroA ? 4 : isZeroAAAA ? 16 : 0;

  // Answer section uses compression pointer 0xC00C pointing to question name at offset 12
  const answerSize = returnAnswer ? 2 + 2 + 2 + 4 + 2 + rdataLength : 0;
  const response = new Uint8Array(12 + qname.length + 4 + answerSize);
  const view = new DataView(response.buffer);

  view.setUint16(0, parsed.id, false);
  const rcode = returnAnswer ? DNS_RCODE_NOERROR : DNS_RCODE_NXDOMAIN;
  // QR=1, RD mirrored, RA=1, RCODE
  const flags = 0x8080 | (parsed.recursionDesired ? 0x0100 : 0) | rcode;
  view.setUint16(2, flags, false);
  view.setUint16(4, 1, false); // QDCOUNT
  view.setUint16(6, returnAnswer ? 1 : 0, false); // ANCOUNT
  view.setUint16(8, 0, false); // NSCOUNT
  view.setUint16(10, 0, false); // ARCOUNT

  response.set(qname, 12);
  let cursor = 12 + qname.length;
  view.setUint16(cursor, question.type, false);
  view.setUint16(cursor + 2, question.qclass, false);
  cursor += 4;

  if (returnAnswer) {
    view.setUint16(cursor, 0xc00c, false); // Pointer to QNAME
    view.setUint16(cursor + 2, question.type, false);
    view.setUint16(cursor + 4, DNS_CLASS_IN, false);
    view.setUint32(cursor + 6, ttlSeconds, false);
    view.setUint16(cursor + 10, rdataLength, false);
    // RDATA bytes remain 0x00 (0.0.0.0 for IPv4, :: for IPv6)
  }

  return response;
}

export function parseDnsMessage(packet: Uint8Array): DnsMessage {
  if (packet.length < 12) {
    throw new Error('DNS packet shorter than 12-byte header');
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const id = view.getUint16(0, false);
  const flags = view.getUint16(2, false);
  const qdCount = view.getUint16(4, false);
  const anCount = view.getUint16(6, false);

  let cursor = 12;
  const questions: DnsQuestion[] = [];
  for (let i = 0; i < qdCount; i += 1) {
    const { name, nextOffset } = decodeDomainName(packet, cursor);
    cursor = nextOffset;
    if (cursor + 4 > packet.length) {
      throw new Error('Truncated DNS question entry');
    }
    questions.push({
      name,
      type: view.getUint16(cursor, false),
      qclass: view.getUint16(cursor + 2, false),
    });
    cursor += 4;
  }

  const answers: DnsAnswer[] = [];
  for (let i = 0; i < anCount; i += 1) {
    const { name, nextOffset } = decodeDomainName(packet, cursor);
    cursor = nextOffset;
    if (cursor + 10 > packet.length) {
      throw new Error('Truncated DNS answer header');
    }
    const type = view.getUint16(cursor, false);
    const ttl = view.getUint32(cursor + 4, false);
    const rdLength = view.getUint16(cursor + 8, false);
    cursor += 10;
    if (cursor + rdLength > packet.length) {
      throw new Error('Truncated DNS answer RDATA');
    }
    const rdata = packet.subarray(cursor, cursor + rdLength);
    let data = '';
    if (type === DNS_TYPE_A && rdLength === 4) {
      data = `${rdata[0]}.${rdata[1]}.${rdata[2]}.${rdata[3]}`;
    } else if (type === DNS_TYPE_AAAA && rdLength === 16) {
      const groups: string[] = [];
      for (let g = 0; g < 16; g += 2) {
        groups.push(((rdata[g] << 8) | rdata[g + 1]).toString(16));
      }
      data = groups.join(':').replace(/(^|:)0(:0)+(:|$)/, '::');
      if (data === '') data = '::';
    } else if (type === DNS_TYPE_CNAME) {
      data = decodeDomainName(packet, cursor).name;
    } else {
      data = Array.from(rdata)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    answers.push({ name, type, ttl, data });
    cursor += rdLength;
  }

  return {
    id,
    isResponse: (flags & 0x8000) !== 0,
    opcode: (flags >> 11) & 0x0f,
    authoritative: (flags & 0x0400) !== 0,
    truncated: (flags & 0x0200) !== 0,
    recursionDesired: (flags & 0x0100) !== 0,
    recursionAvailable: (flags & 0x0080) !== 0,
    rcode: flags & 0x0f,
    questions,
    answers,
  };
}

export function packetToHexPreview(packet: Uint8Array, maxBytes = 48): string {
  const slice = packet.subarray(0, maxBytes);
  const hex = Array.from(slice)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
  return packet.length > maxBytes ? `${hex} ... (${packet.length}B)` : `${hex} (${packet.length}B)`;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
