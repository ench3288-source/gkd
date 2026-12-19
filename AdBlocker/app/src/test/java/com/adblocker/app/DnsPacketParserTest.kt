package com.adblocker.app

import com.adblocker.app.vpn.DnsPacketParser
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer

class DnsPacketParserTest {

    private fun buildDnsQuery(txId: Int, domain: String, qType: Int): ByteArray {
        val labels = domain.split(".")
        val buf = ByteBuffer.allocate(512)
        buf.putShort(txId.toShort())
        buf.putShort(0x0100.toShort()) // RD=1
        buf.putShort(1) // QDCOUNT=1
        buf.putShort(0)
        buf.putShort(0)
        buf.putShort(0)
        for (label in labels) {
            val bytes = label.toByteArray(Charsets.US_ASCII)
            buf.put(bytes.size.toByte())
            buf.put(bytes)
        }
        buf.put(0)
        buf.putShort(qType.toShort())
        buf.putShort(1) // IN
        return buf.array().copyOf(buf.position())
    }

    private fun buildIpv4UdpPacket(srcIp: ByteArray, dstIp: ByteArray, srcPort: Int, dstPort: Int, payload: ByteArray): ByteArray {
        val udpLen = 8 + payload.size
        val totalLen = 20 + udpLen
        val pkt = ByteBuffer.allocate(totalLen)
        pkt.put(0x45.toByte())
        pkt.put(0)
        pkt.putShort(totalLen.toShort())
        pkt.putShort(0)
        pkt.putShort(0)
        pkt.put(64)
        pkt.put(DnsPacketParser.PROTO_UDP.toByte())
        pkt.putShort(0)
        pkt.put(srcIp)
        pkt.put(dstIp)
        pkt.putShort(srcPort.toShort())
        pkt.putShort(dstPort.toShort())
        pkt.putShort(udpLen.toShort())
        pkt.putShort(0)
        pkt.put(payload)
        return pkt.array()
    }

    private fun buildIpv6UdpPacket(srcIp: ByteArray, dstIp: ByteArray, srcPort: Int, dstPort: Int, payload: ByteArray): ByteArray {
        val udpLen = 8 + payload.size
        val pkt = ByteBuffer.allocate(40 + udpLen)
        pkt.putInt(0x60000000)
        pkt.putShort(udpLen.toShort())
        pkt.put(DnsPacketParser.PROTO_UDP.toByte())
        pkt.put(64)
        pkt.put(srcIp)
        pkt.put(dstIp)
        pkt.putShort(srcPort.toShort())
        pkt.putShort(dstPort.toShort())
        pkt.putShort(udpLen.toShort())
        pkt.putShort(0)
        pkt.put(payload)
        return pkt.array()
    }

    private fun buildIpv6TcpSynPacket(srcIp: ByteArray, dstIp: ByteArray, srcPort: Int, dstPort: Int): ByteArray {
        val pkt = ByteBuffer.allocate(60)
        pkt.putInt(0x60000000)
        pkt.putShort(20)
        pkt.put(DnsPacketParser.PROTO_TCP.toByte())
        pkt.put(64)
        pkt.put(srcIp)
        pkt.put(dstIp)
        pkt.putShort(srcPort.toShort())
        pkt.putShort(dstPort.toShort())
        pkt.putInt(1000) // seq
        pkt.putInt(0) // ack
        pkt.put(0x50.toByte()) // 20 bytes
        pkt.put(0x02.toByte()) // SYN
        pkt.putShort(0)
        pkt.putShort(0)
        pkt.putShort(0)
        return pkt.array()
    }

    private fun u16(buf: ByteArray, offset: Int): Int =
        ((buf[offset].toInt() and 0xFF) shl 8) or (buf[offset + 1].toInt() and 0xFF)

    @Test
    fun ipv4UdpDnsReplyHasValidIpAndUdpChecksums() {
        val query = buildDnsQuery(0x1234, "Ads.Example.COM", DnsPacketParser.TYPE_A)
        val reqBytes = buildIpv4UdpPacket(
            byteArrayOf(10, 0, 0, 1),
            byteArrayOf(10, 254.toByte(), 254.toByte(), 2),
            51234,
            53,
            query,
        )
        val parsed = DnsPacketParser.parseUdpPacket(reqBytes, reqBytes.size)
        assertNotNull(parsed)
        val q = DnsPacketParser.parseFirstQuestion(parsed!!.dnsPayload)
        assertNotNull(q)
        assertEquals("ads.example.com", q!!.name)

        val blocked = DnsPacketParser.buildBlockedDnsResponse(parsed.dnsPayload, q)
        val reply = DnsPacketParser.buildUdpReplyPacket(parsed, blocked)

        val ipCsumVerify = DnsPacketParser.computeInternetChecksum(reply, 0, 20)
        assertEquals("IPv4 header checksum should verify to 0", 0, ipCsumVerify)

        val udpCsumVerify = DnsPacketParser.computeTransportChecksumV4(
            srcIp = reply.copyOfRange(12, 16),
            dstIp = reply.copyOfRange(16, 20),
            protocol = DnsPacketParser.PROTO_UDP,
            packet = reply,
            transportOffset = 20,
            transportLength = reply.size - 20,
        )
        assertEquals("IPv4 UDP checksum should verify to 0", 0, udpCsumVerify)
        assertArrayEquals(byteArrayOf(0, 0, 0, 0), blocked.copyOfRange(blocked.size - 4, blocked.size))
    }

    @Test
    fun ipv6UdpDnsReplyMustHaveNonZeroValidRfc8200Checksum() {
        val src = ByteArray(16).apply { this[0] = 0xFD.toByte(); this[15] = 0x01 }
        val dst = ByteArray(16).apply { this[0] = 0xFD.toByte(); this[15] = 0x02 }
        val query = buildDnsQuery(0xABCD, "tracker.example.org", DnsPacketParser.TYPE_AAAA)
        val reqBytes = buildIpv6UdpPacket(src, dst, 55555, 53, query)

        val parsed = DnsPacketParser.parseUdpPacket(reqBytes, reqBytes.size)
        assertNotNull(parsed)
        val q = DnsPacketParser.parseFirstQuestion(parsed!!.dnsPayload)
        assertNotNull(q)

        val blocked = DnsPacketParser.buildBlockedDnsResponse(parsed.dnsPayload, q!!)
        val reply = DnsPacketParser.buildUdpReplyPacket(parsed, blocked)

        val encodedChecksum = u16(reply, 46)
        assertNotEquals("RFC 8200 forbids zero IPv6 UDP checksum", 0, encodedChecksum)

        val verified = DnsPacketParser.computeTransportChecksumV6(
            srcIp = reply.copyOfRange(8, 24),
            dstIp = reply.copyOfRange(24, 40),
            protocol = DnsPacketParser.PROTO_UDP,
            packet = reply,
            transportOffset = 40,
            transportLength = reply.size - 40,
        )
        assertEquals("RFC 8200 IPv6 UDP checksum must verify to 0", 0, verified)
    }

    @Test
    fun ipv6ClientTcpDnsReturnsValidRstAck() {
        val src = ByteArray(16).apply { this[0] = 0xFD.toByte(); this[15] = 0x01 }
        val dst = ByteArray(16).apply { this[0] = 0xFD.toByte(); this[15] = 0x02 }
        val syn = buildIpv6TcpSynPacket(src, dst, 49000, 53)

        val parsed = DnsPacketParser.parseTcpDnsPacket(syn, syn.size)
        assertNotNull(parsed)
        val rst = DnsPacketParser.buildTcpRstReply(parsed!!)
        assertEquals(0x14, rst[53].toInt() and 0xFF) // RST | ACK

        val verified = DnsPacketParser.computeTransportChecksumV6(
            srcIp = rst.copyOfRange(8, 24),
            dstIp = rst.copyOfRange(24, 40),
            protocol = DnsPacketParser.PROTO_TCP,
            packet = rst,
            transportOffset = 40,
            transportLength = 20,
        )
        assertEquals(0, verified)
    }

    @Test
    fun malformedCompressionPointerQuestionIsRejected() {
        val malformed = byteArrayOf(
            0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0xC0.toByte(), 0x0C, 0x00, 0x01, 0x00, 0x01,
        )
        assertNull(DnsPacketParser.parseFirstQuestion(malformed))
    }

    @Test
    fun servFailResponseSetsRcode2AndPreservesTxId() {
        val query = buildDnsQuery(0x4567, "example.com", DnsPacketParser.TYPE_A)
        val reply = DnsPacketParser.buildServFailResponse(query)
        assertNotNull(reply)
        assertEquals(0x45, reply!![0].toInt() and 0xFF)
        assertEquals(0x67, reply[1].toInt() and 0xFF)
        assertTrue((reply[2].toInt() and 0x80) != 0) // QR=1
        assertEquals(2, reply[3].toInt() and 0x0F) // SERVFAIL
    }
}
