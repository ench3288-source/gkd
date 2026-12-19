package com.adblocker.app.vpn

import java.nio.ByteBuffer

/**
 * IPv4/IPv6 + UDP DNS packet parser and response codec for local DNS-only VpnService.
 *
 * Key protocol guarantees:
 * - IPv6 UDP checksums are computed over the RFC 8200 pseudo-header and are NEVER zero
 *   (a computed 0x0000 is encoded as 0xFFFF per RFC 8200 §8.1).
 * - IPv4 UDP checksums are also computed over the RFC 768 pseudo-header (0x0000 -> 0xFFFF).
 * - Client-initiated TCP DNS (port 53) is NOT proxied by this userspace engine; a valid
 *   RFC 9293 TCP RST helper is provided so clients promptly fall back to UDP DNS instead
 *   of stalling on connection timeouts.
 */
object DnsPacketParser {
    const val PROTO_TCP = 6
    const val PROTO_UDP = 17
    const val TYPE_A = 1
    const val TYPE_AAAA = 28

    private const val TCP_FLAG_RST = 0x04
    private const val TCP_FLAG_ACK = 0x10
    private const val TCP_FLAG_SYN = 0x02

    data class UdpDnsPacket(
        val ipVersion: Int,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val dnsPayload: ByteArray,
    )

    data class TcpDnsPacket(
        val ipVersion: Int,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val seqNum: Long,
        val ackNum: Long,
        val flags: Int,
        val payloadLength: Int,
    )

    data class DnsQuestion(
        val name: String,
        val qType: Int,
        val qClass: Int,
        val endOffset: Int,
    )

    fun parseUdpPacket(buffer: ByteArray, length: Int): UdpDnsPacket? {
        if (length < 28) return null
        val version = (buffer[0].toInt() ushr 4) and 0x0F
        return when (version) {
            4 -> {
                val ihl = (buffer[0].toInt() and 0x0F) * 4
                if (ihl < 20 || length < ihl + 8) return null
                // Reject IPv4 fragmented packets rather than misparsing partial UDP headers.
                val flagsAndFrag = readU16(buffer, 6)
                if ((flagsAndFrag and 0x1FFF) != 0) return null
                if ((buffer[9].toInt() and 0xFF) != PROTO_UDP) return null

                val totalLen = minOf(length, readU16(buffer, 2))
                if (totalLen < ihl + 8) return null
                val srcPort = readU16(buffer, ihl)
                val dstPort = readU16(buffer, ihl + 2)
                if (dstPort != 53) return null
                val udpLen = readU16(buffer, ihl + 4)
                if (udpLen < 8) return null
                val payloadEnd = minOf(totalLen, ihl + udpLen)
                if (payloadEnd <= ihl + 8) return null

                UdpDnsPacket(
                    ipVersion = 4,
                    srcIp = buffer.copyOfRange(12, 16),
                    dstIp = buffer.copyOfRange(16, 20),
                    srcPort = srcPort,
                    dstPort = dstPort,
                    dnsPayload = buffer.copyOfRange(ihl + 8, payloadEnd),
                )
            }
            6 -> {
                if (length < 48) return null
                // Only handle direct UDP next-header (17); safely ignore extension headers/other protos.
                if ((buffer[6].toInt() and 0xFF) != PROTO_UDP) return null
                val ipPayloadLen = readU16(buffer, 4)
                if (ipPayloadLen < 8) return null
                val packetEnd = minOf(length, 40 + ipPayloadLen)
                if (packetEnd < 48) return null
                val srcPort = readU16(buffer, 40)
                val dstPort = readU16(buffer, 42)
                if (dstPort != 53) return null
                val udpLen = readU16(buffer, 44)
                if (udpLen < 8) return null
                val payloadEnd = minOf(packetEnd, 40 + udpLen)
                if (payloadEnd <= 48) return null

                UdpDnsPacket(
                    ipVersion = 6,
                    srcIp = buffer.copyOfRange(8, 24),
                    dstIp = buffer.copyOfRange(24, 40),
                    srcPort = srcPort,
                    dstPort = dstPort,
                    dnsPayload = buffer.copyOfRange(48, payloadEnd),
                )
            }
            else -> null
        }
    }

    /**
     * Parses incoming client TCP packets targeting port 53 so we can return a clean RST
     * instructing the resolver to fall back to UDP DNS promptly.
     */
    fun parseTcpDnsPacket(buffer: ByteArray, length: Int): TcpDnsPacket? {
        if (length < 40) return null
        val version = (buffer[0].toInt() ushr 4) and 0x0F
        return when (version) {
            4 -> {
                val ihl = (buffer[0].toInt() and 0x0F) * 4
                if (ihl < 20 || length < ihl + 20) return null
                val flagsAndFrag = readU16(buffer, 6)
                if ((flagsAndFrag and 0x1FFF) != 0) return null
                if ((buffer[9].toInt() and 0xFF) != PROTO_TCP) return null
                val totalLen = minOf(length, readU16(buffer, 2))
                if (totalLen < ihl + 20) return null

                val srcPort = readU16(buffer, ihl)
                val dstPort = readU16(buffer, ihl + 2)
                if (dstPort != 53) return null
                val dataOffset = ((buffer[ihl + 12].toInt() ushr 4) and 0x0F) * 4
                if (dataOffset < 20 || totalLen < ihl + dataOffset) return null
                val flags = buffer[ihl + 13].toInt() and 0xFF
                if ((flags and TCP_FLAG_RST) != 0) return null

                TcpDnsPacket(
                    ipVersion = 4,
                    srcIp = buffer.copyOfRange(12, 16),
                    dstIp = buffer.copyOfRange(16, 20),
                    srcPort = srcPort,
                    dstPort = dstPort,
                    seqNum = readU32(buffer, ihl + 4),
                    ackNum = readU32(buffer, ihl + 8),
                    flags = flags,
                    payloadLength = (totalLen - ihl - dataOffset).coerceAtLeast(0),
                )
            }
            6 -> {
                if (length < 60) return null
                if ((buffer[6].toInt() and 0xFF) != PROTO_TCP) return null
                val ipPayloadLen = readU16(buffer, 4)
                val totalLen = minOf(length, 40 + ipPayloadLen)
                if (totalLen < 60) return null

                val srcPort = readU16(buffer, 40)
                val dstPort = readU16(buffer, 42)
                if (dstPort != 53) return null
                val dataOffset = ((buffer[52].toInt() ushr 4) and 0x0F) * 4
                if (dataOffset < 20 || totalLen < 40 + dataOffset) return null
                val flags = buffer[53].toInt() and 0xFF
                if ((flags and TCP_FLAG_RST) != 0) return null

                TcpDnsPacket(
                    ipVersion = 6,
                    srcIp = buffer.copyOfRange(8, 24),
                    dstIp = buffer.copyOfRange(24, 40),
                    srcPort = srcPort,
                    dstPort = dstPort,
                    seqNum = readU32(buffer, 44),
                    ackNum = readU32(buffer, 48),
                    flags = flags,
                    payloadLength = (totalLen - 40 - dataOffset).coerceAtLeast(0),
                )
            }
            else -> null
        }
    }

    fun buildTcpRstReply(request: TcpDnsPacket): ByteArray {
        val tcpLen = 20
        val hasAck = (request.flags and TCP_FLAG_ACK) != 0
        val rstSeq = if (hasAck) request.ackNum else 0L
        val rstAck = if (hasAck) 0L else {
            val synAdvance = if ((request.flags and TCP_FLAG_SYN) != 0) 1L else 0L
            (request.seqNum + request.payloadLength + synAdvance) and 0xFFFFFFFFL
        }
        val rstFlags = if (hasAck) TCP_FLAG_RST else (TCP_FLAG_RST or TCP_FLAG_ACK)

        return if (request.ipVersion == 4) {
            val totalLen = 20 + tcpLen
            val bytes = ByteArray(totalLen)
            val pkt = ByteBuffer.wrap(bytes)
            pkt.put(0x45.toByte())
            pkt.put(0)
            pkt.putShort(totalLen.toShort())
            pkt.putShort(0)
            pkt.putShort(0)
            pkt.put(64)
            pkt.put(PROTO_TCP.toByte())
            pkt.putShort(0)
            pkt.put(request.dstIp)
            pkt.put(request.srcIp)
            // TCP header
            pkt.putShort(request.dstPort.toShort())
            pkt.putShort(request.srcPort.toShort())
            pkt.putInt(rstSeq.toInt())
            pkt.putInt(rstAck.toInt())
            pkt.put(0x50.toByte()) // Data offset = 5 (20 bytes)
            pkt.put(rstFlags.toByte())
            pkt.putShort(0)
            pkt.putShort(0)
            pkt.putShort(0)

            val ipCsum = computeInternetChecksum(bytes, 0, 20)
            bytes[10] = (ipCsum ushr 8).toByte()
            bytes[11] = (ipCsum and 0xFF).toByte()

            val tcpCsum = computeTransportChecksumV4(request.dstIp, request.srcIp, PROTO_TCP, bytes, 20, tcpLen)
            bytes[36] = (tcpCsum ushr 8).toByte()
            bytes[37] = (tcpCsum and 0xFF).toByte()
            bytes
        } else {
            val bytes = ByteArray(40 + tcpLen)
            val pkt = ByteBuffer.wrap(bytes)
            pkt.putInt(0x60000000)
            pkt.putShort(tcpLen.toShort())
            pkt.put(PROTO_TCP.toByte())
            pkt.put(64)
            pkt.put(request.dstIp)
            pkt.put(request.srcIp)
            // TCP header
            pkt.putShort(request.dstPort.toShort())
            pkt.putShort(request.srcPort.toShort())
            pkt.putInt(rstSeq.toInt())
            pkt.putInt(rstAck.toInt())
            pkt.put(0x50.toByte())
            pkt.put(rstFlags.toByte())
            pkt.putShort(0)
            pkt.putShort(0)
            pkt.putShort(0)

            val tcpCsum = computeTransportChecksumV6(request.dstIp, request.srcIp, PROTO_TCP, bytes, 40, tcpLen)
            bytes[56] = (tcpCsum ushr 8).toByte()
            bytes[57] = (tcpCsum and 0xFF).toByte()
            bytes
        }
    }

    fun parseFirstQuestion(dnsPayload: ByteArray): DnsQuestion? {
        if (dnsPayload.size < 12) return null
        // Must be a query (QR == 0)
        if ((dnsPayload[2].toInt() and 0x80) != 0) return null
        val qdCount = readU16(dnsPayload, 4)
        if (qdCount < 1) return null

        var offset = 12
        val labels = ArrayList<String>(6)
        var totalNameLen = 0
        var steps = 0
        while (offset < dnsPayload.size && steps < 128) {
            steps += 1
            val len = dnsPayload[offset].toInt() and 0xFF
            if (len == 0) {
                offset += 1
                break
            }
            // Reject compression pointers or oversized labels in question section.
            if ((len and 0xC0) != 0 || len > 63) return null
            offset += 1
            if (offset + len > dnsPayload.size) return null
            totalNameLen += len + (if (labels.isEmpty()) 0 else 1)
            if (totalNameLen > 253) return null
            labels.add(String(dnsPayload, offset, len, Charsets.US_ASCII))
            offset += len
        }
        if (labels.isEmpty() || offset + 4 > dnsPayload.size) return null

        return DnsQuestion(
            name = labels.joinToString(".").lowercase(),
            qType = readU16(dnsPayload, offset),
            qClass = readU16(dnsPayload, offset + 2),
            endOffset = offset + 4,
        )
    }

    fun buildBlockedDnsResponse(query: ByteArray, question: DnsQuestion): ByteArray {
        val headerAndQuestion = query.copyOfRange(0, question.endOffset)
        val extraBytes = when (question.qType) {
            TYPE_A -> 16
            TYPE_AAAA -> 28
            else -> 0
        }
        val out = ByteBuffer.allocate(headerAndQuestion.size + extraBytes)
        out.put(headerAndQuestion)
        // Preserve RD bit, set QR=1, clear AA/TC.
        out.put(2, ((query[2].toInt() and 0x01) or 0x80).toByte())
        // Set RA=1, Z=0, RCODE=0 (or NXDOMAIN=3 below).
        out.put(3, 0x80.toByte())
        out.putShort(4, 1) // QDCOUNT = 1
        out.putShort(8, 0) // NSCOUNT = 0
        out.putShort(10, 0) // ARCOUNT = 0

        when (question.qType) {
            TYPE_A -> {
                out.putShort(6, 1) // ANCOUNT = 1
                out.putShort(0xC00C.toShort()) // Pointer to QNAME
                out.putShort(TYPE_A.toShort())
                out.putShort(1) // IN
                out.putInt(60) // TTL = 60s
                out.putShort(4)
                out.put(ByteArray(4)) // 0.0.0.0
            }
            TYPE_AAAA -> {
                out.putShort(6, 1) // ANCOUNT = 1
                out.putShort(0xC00C.toShort())
                out.putShort(TYPE_AAAA.toShort())
                out.putShort(1) // IN
                out.putInt(60) // TTL = 60s
                out.putShort(16)
                out.put(ByteArray(16)) // ::
            }
            else -> {
                out.put(3, 0x83.toByte()) // RA=1, RCODE=3 (NXDOMAIN)
                out.putShort(6, 0)
            }
        }
        return out.array().copyOf(out.position())
    }

    /**
     * Builds a minimal SERVFAIL response so clients fail cleanly when upstream DNS times out
     * or fails instead of stalling silently.
     */
    fun buildServFailResponse(query: ByteArray): ByteArray? {
        if (query.size < 12) return null
        val q = parseFirstQuestion(query)
        val endOffset = q?.endOffset ?: 12
        val reply = query.copyOfRange(0, endOffset)
        reply[2] = ((query[2].toInt() and 0x01) or 0x80).toByte() // QR=1, preserve RD
        reply[3] = 0x82.toByte() // RA=1, RCODE=2 (SERVFAIL)
        reply[4] = if (q != null) 0 else 0
        reply[5] = if (q != null) 1 else 0
        reply[6] = 0
        reply[7] = 0
        reply[8] = 0
        reply[9] = 0
        reply[10] = 0
        reply[11] = 0
        return reply
    }

    fun buildUdpReplyPacket(request: UdpDnsPacket, dnsReply: ByteArray): ByteArray {
        val udpLen = 8 + dnsReply.size
        return if (request.ipVersion == 4) {
            val totalLen = 20 + udpLen
            val bytes = ByteArray(totalLen)
            val pkt = ByteBuffer.wrap(bytes)
            pkt.put(0x45.toByte())
            pkt.put(0)
            pkt.putShort(totalLen.toShort())
            pkt.putShort(0)
            pkt.putShort(0)
            pkt.put(64)
            pkt.put(PROTO_UDP.toByte())
            pkt.putShort(0)
            pkt.put(request.dstIp)
            pkt.put(request.srcIp)
            pkt.putShort(request.dstPort.toShort())
            pkt.putShort(request.srcPort.toShort())
            pkt.putShort(udpLen.toShort())
            pkt.putShort(0)
            pkt.put(dnsReply)

            val ipCsum = computeInternetChecksum(bytes, 0, 20)
            bytes[10] = (ipCsum ushr 8).toByte()
            bytes[11] = (ipCsum and 0xFF).toByte()

            val rawUdpCsum = computeTransportChecksumV4(request.dstIp, request.srcIp, PROTO_UDP, bytes, 20, udpLen)
            val udpCsum = if (rawUdpCsum == 0) 0xFFFF else rawUdpCsum
            bytes[26] = (udpCsum ushr 8).toByte()
            bytes[27] = (udpCsum and 0xFF).toByte()
            bytes
        } else {
            val bytes = ByteArray(40 + udpLen)
            val pkt = ByteBuffer.wrap(bytes)
            pkt.putInt(0x60000000)
            pkt.putShort(udpLen.toShort())
            pkt.put(PROTO_UDP.toByte())
            pkt.put(64)
            pkt.put(request.dstIp)
            pkt.put(request.srcIp)
            pkt.putShort(request.dstPort.toShort())
            pkt.putShort(request.srcPort.toShort())
            pkt.putShort(udpLen.toShort())
            pkt.putShort(0)
            pkt.put(dnsReply)

            // RFC 8200 §8.1: IPv6 UDP checksum MUST NOT be zero.
            val rawUdpCsum = computeTransportChecksumV6(request.dstIp, request.srcIp, PROTO_UDP, bytes, 40, udpLen)
            val udpCsum = if (rawUdpCsum == 0) 0xFFFF else rawUdpCsum
            bytes[46] = (udpCsum ushr 8).toByte()
            bytes[47] = (udpCsum and 0xFF).toByte()
            bytes
        }
    }

    /**
     * Computes RFC 1071 one's-complement checksum for IPv4 UDP/TCP over the pseudo-header.
     */
    fun computeTransportChecksumV4(
        srcIp: ByteArray,
        dstIp: ByteArray,
        protocol: Int,
        packet: ByteArray,
        transportOffset: Int,
        transportLength: Int,
    ): Int {
        var sum = 0L
        sum += readU16(srcIp, 0) + readU16(srcIp, 2)
        sum += readU16(dstIp, 0) + readU16(dstIp, 2)
        sum += protocol and 0xFF
        sum += transportLength and 0xFFFF
        sum += sumWords(packet, transportOffset, transportLength)
        return finalizeChecksum(sum)
    }

    /**
     * Computes RFC 8200 one's-complement checksum for IPv6 UDP/TCP over the 40-byte pseudo-header.
     */
    fun computeTransportChecksumV6(
        srcIp: ByteArray,
        dstIp: ByteArray,
        protocol: Int,
        packet: ByteArray,
        transportOffset: Int,
        transportLength: Int,
    ): Int {
        var sum = 0L
        var i = 0
        while (i < 16) {
            sum += readU16(srcIp, i)
            sum += readU16(dstIp, i)
            i += 2
        }
        sum += (transportLength ushr 16) and 0xFFFF
        sum += transportLength and 0xFFFF
        sum += protocol and 0xFF
        sum += sumWords(packet, transportOffset, transportLength)
        return finalizeChecksum(sum)
    }

    fun computeInternetChecksum(buf: ByteArray, start: Int, len: Int): Int {
        return finalizeChecksum(sumWords(buf, start, len))
    }

    private fun sumWords(buf: ByteArray, start: Int, len: Int): Long {
        var sum = 0L
        var i = start
        val end = start + len
        while (i + 1 < end) {
            sum += readU16(buf, i)
            i += 2
        }
        if (i < end) {
            sum += (buf[i].toInt() and 0xFF) shl 8
        }
        return sum
    }

    private fun finalizeChecksum(initialSum: Long): Int {
        var sum = initialSum
        while ((sum ushr 16) != 0L) {
            sum = (sum and 0xFFFFL) + (sum ushr 16)
        }
        return (sum.inv() and 0xFFFFL).toInt()
    }

    private fun readU16(buf: ByteArray, offset: Int): Int =
        ((buf[offset].toInt() and 0xFF) shl 8) or (buf[offset + 1].toInt() and 0xFF)

    private fun readU32(buf: ByteArray, offset: Int): Long =
        (((buf[offset].toLong() and 0xFFL) shl 24) or
            ((buf[offset + 1].toLong() and 0xFFL) shl 16) or
            ((buf[offset + 2].toLong() and 0xFFL) shl 8) or
            (buf[offset + 3].toLong() and 0xFFL))
}
