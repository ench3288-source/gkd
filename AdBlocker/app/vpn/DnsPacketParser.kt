package com.adblocker.app.vpn

import java.nio.ByteBuffer

/**
 * IPv4/IPv6 + UDP packet parser and DNS wire-format query/response codec
 * for local DNS-only VpnService routing.
 */
object DnsPacketParser {
    const val PROTO_UDP = 17
    const val TYPE_A = 1
    const val TYPE_AAAA = 28

    data class UdpDnsPacket(
        val ipVersion: Int,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val dnsPayload: ByteArray,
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
                if (length < ihl + 8 || (buffer[9].toInt() and 0xFF) != PROTO_UDP) return null
                val srcPort = readU16(buffer, ihl)
                val dstPort = readU16(buffer, ihl + 2)
                if (dstPort != 53) return null
                val udpLen = readU16(buffer, ihl + 4)
                val payloadEnd = minOf(length, ihl + udpLen)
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
                if (length < 48 || (buffer[6].toInt() and 0xFF) != PROTO_UDP) return null
                val srcPort = readU16(buffer, 40)
                val dstPort = readU16(buffer, 42)
                if (dstPort != 53) return null
                val udpLen = readU16(buffer, 44)
                val payloadEnd = minOf(length, 40 + udpLen)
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

    fun parseFirstQuestion(dnsPayload: ByteArray): DnsQuestion? {
        if (dnsPayload.size < 12) return null
        val qdCount = readU16(dnsPayload, 4)
        if (qdCount < 1) return null
        var offset = 12
        val labels = mutableListOf<String>()
        var steps = 0
        while (offset < dnsPayload.size && steps < 64) {
            steps += 1
            val len = dnsPayload[offset].toInt() and 0xFF
            if (len == 0) {
                offset += 1
                break
            }
            // Reject unexpected compression pointer in question section
            if ((len and 0xC0) == 0xC0) return null
            offset += 1
            if (offset + len > dnsPayload.size) return null
            labels.add(String(dnsPayload, offset, len, Charsets.US_ASCII))
            offset += len
        }
        if (offset + 4 > dnsPayload.size) return null
        return DnsQuestion(
            name = labels.joinToString(".").lowercase(),
            qType = readU16(dnsPayload, offset),
            qClass = readU16(dnsPayload, offset + 2),
            endOffset = offset + 4,
        )
    }

    fun buildBlockedDnsResponse(query: ByteArray, question: DnsQuestion): ByteArray {
        val headerAndQuestion = query.copyOfRange(0, question.endOffset)
        // QR=1, RD preserved, RA=1, RCODE=0
        val out = ByteBuffer.allocate(headerAndQuestion.size + if (question.qType == TYPE_AAAA) 28 else 16)
        out.put(headerAndQuestion)
        out.put(2, ((query[2].toInt() and 0x01) or 0x80).toByte())
        out.put(3, 0x80.toByte())
        when (question.qType) {
            TYPE_A -> {
                out.putShort(6, 1)
                out.putShort(0xC00C.toShort())
                out.putShort(TYPE_A.toShort())
                out.putShort(1) // IN
                out.putInt(60) // TTL
                out.putShort(4)
                out.put(ByteArray(4)) // 0.0.0.0
            }
            TYPE_AAAA -> {
                out.putShort(6, 1)
                out.putShort(0xC00C.toShort())
                out.putShort(TYPE_AAAA.toShort())
                out.putShort(1) // IN
                out.putInt(60)
                out.putShort(16)
                out.put(ByteArray(16)) // ::
            }
            else -> {
                // NXDOMAIN for non-A/AAAA records
                out.put(3, 0x83.toByte())
                out.putShort(6, 0)
            }
        }
        return out.array().copyOf(out.position())
    }

    fun buildUdpReplyPacket(request: UdpDnsPacket, dnsReply: ByteArray): ByteArray {
        return if (request.ipVersion == 4) {
            val totalLen = 20 + 8 + dnsReply.size
            val pkt = ByteBuffer.allocate(totalLen)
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
            pkt.putShort((8 + dnsReply.size).toShort())
            pkt.putShort(0)
            pkt.put(dnsReply)
            val bytes = pkt.array()
            val csum = computeIpv4Checksum(bytes, 0, 20)
            bytes[10] = (csum ushr 8).toByte()
            bytes[11] = (csum and 0xFF).toByte()
            bytes
        } else {
            val udpLen = 8 + dnsReply.size
            val pkt = ByteBuffer.allocate(40 + udpLen)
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
            pkt.array()
        }
    }

    private fun readU16(buf: ByteArray, offset: Int): Int =
        ((buf[offset].toInt() and 0xFF) shl 8) or (buf[offset + 1].toInt() and 0xFF)

    private fun computeIpv4Checksum(buf: ByteArray, start: Int, len: Int): Int {
        var sum = 0
        var i = start
        while (i < start + len) {
            val word = ((buf[i].toInt() and 0xFF) shl 8) or (buf[i + 1].toInt() and 0xFF)
            sum += word
            i += 2
        }
        while ((sum ushr 16) != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        return sum.inv() and 0xFFFF
    }
}
