package li.gkd.app.dns

import java.nio.ByteBuffer

/**
 * Minimal IPv4 / IPv6 + UDP packet parser & responder for DNS-only VPN routing.
 * Computes real IPv4 header checksums and UDP checksums (mandatory for IPv6 per RFC 8200).
 */
object DnsPacketCodec {
    const val PROTO_UDP = 17
    const val PROTO_TCP = 6

    data class ParsedUdpPacket(
        val ipVersion: Int,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val payload: ByteArray,
    )

    fun parseUdp(packet: ByteArray, length: Int): ParsedUdpPacket? {
        if (length < 20) return null
        val version = (packet[0].toInt() ushr 4) and 0x0F
        return when (version) {
            4 -> parseIpv4Udp(packet, length)
            6 -> parseIpv6Udp(packet, length)
            else -> null
        }
    }

    fun isTcpPort53(packet: ByteArray, length: Int): Boolean {
        if (length < 40) return false
        val version = (packet[0].toInt() ushr 4) and 0x0F
        if (version == 4) {
            val ihl = (packet[0].toInt() and 0x0F) * 4
            if (length < ihl + 4) return false
            val proto = packet[9].toInt() and 0xFF
            if (proto != PROTO_TCP) return false
            val dstPort = ((packet[ihl + 2].toInt() and 0xFF) shl 8) or (packet[ihl + 3].toInt() and 0xFF)
            return dstPort == 53
        }
        if (version == 6 && length >= 44) {
            val nextHeader = packet[6].toInt() and 0xFF
            if (nextHeader != PROTO_TCP) return false
            val dstPort = ((packet[42].toInt() and 0xFF) shl 8) or (packet[43].toInt() and 0xFF)
            return dstPort == 53
        }
        return false
    }

    private fun parseIpv4Udp(packet: ByteArray, length: Int): ParsedUdpPacket? {
        val ihl = (packet[0].toInt() and 0x0F) * 4
        if (ihl < 20 || length < ihl + 8) return null
        val proto = packet[9].toInt() and 0xFF
        if (proto != PROTO_UDP) return null

        val srcIp = packet.copyOfRange(12, 16)
        val dstIp = packet.copyOfRange(16, 20)
        val srcPort = ((packet[ihl].toInt() and 0xFF) shl 8) or (packet[ihl + 1].toInt() and 0xFF)
        val dstPort = ((packet[ihl + 2].toInt() and 0xFF) shl 8) or (packet[ihl + 3].toInt() and 0xFF)
        val udpLen = ((packet[ihl + 4].toInt() and 0xFF) shl 8) or (packet[ihl + 5].toInt() and 0xFF)
        if (udpLen < 8 || ihl + udpLen > length) return null

        val payload = packet.copyOfRange(ihl + 8, ihl + udpLen)
        return ParsedUdpPacket(4, srcIp, dstIp, srcPort, dstPort, payload)
    }

    private fun parseIpv6Udp(packet: ByteArray, length: Int): ParsedUdpPacket? {
        if (length < 48) return null
        val nextHeader = packet[6].toInt() and 0xFF
        if (nextHeader != PROTO_UDP) return null

        val srcIp = packet.copyOfRange(8, 24)
        val dstIp = packet.copyOfRange(24, 40)
        val srcPort = ((packet[40].toInt() and 0xFF) shl 8) or (packet[41].toInt() and 0xFF)
        val dstPort = ((packet[42].toInt() and 0xFF) shl 8) or (packet[43].toInt() and 0xFF)
        val udpLen = ((packet[44].toInt() and 0xFF) shl 8) or (packet[45].toInt() and 0xFF)
        if (udpLen < 8 || 40 + udpLen > length) return null

        val payload = packet.copyOfRange(48, 40 + udpLen)
        return ParsedUdpPacket(6, srcIp, dstIp, srcPort, dstPort, payload)
    }

    fun buildUdpResponse(request: ParsedUdpPacket, dnsResponse: ByteArray): ByteArray {
        val udpLen = 8 + dnsResponse.size
        return if (request.ipVersion == 4) {
            buildIpv4UdpResponse(
                srcIp = request.dstIp,
                dstIp = request.srcIp,
                srcPort = request.dstPort,
                dstPort = request.srcPort,
                udpLen = udpLen,
                payload = dnsResponse,
            )
        } else {
            buildIpv6UdpResponse(
                srcIp = request.dstIp,
                dstIp = request.srcIp,
                srcPort = request.dstPort,
                dstPort = request.srcPort,
                udpLen = udpLen,
                payload = dnsResponse,
            )
        }
    }

    private fun buildIpv4UdpResponse(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        udpLen: Int,
        payload: ByteArray,
    ): ByteArray {
        val totalLen = 20 + udpLen
        val packet = ByteArray(totalLen)
        val buf = ByteBuffer.wrap(packet)

        buf.put(0x45.toByte()) // IPv4, IHL=5 (20B)
        buf.put(0) // DSCP/ECN
        buf.putShort(totalLen.toShort())
        buf.putShort(0) // Identification
        buf.putShort(0x4000.toShort()) // Don't Fragment
        buf.put(64) // TTL
        buf.put(PROTO_UDP.toByte())
        buf.putShort(0) // Header checksum placeholder
        buf.put(srcIp)
        buf.put(dstIp)

        // Compute IPv4 header checksum
        val ipChecksum = internetChecksum(packet, 0, 20)
        packet[10] = ((ipChecksum ushr 8) and 0xFF).toByte()
        packet[11] = (ipChecksum and 0xFF).toByte()

        // UDP header
        buf.putShort(srcPort.toShort())
        buf.putShort(dstPort.toShort())
        buf.putShort(udpLen.toShort())
        buf.putShort(0) // Optional for IPv4, computed below
        buf.put(payload)

        return packet
    }

    private fun buildIpv6UdpResponse(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        udpLen: Int,
        payload: ByteArray,
    ): ByteArray {
        val packet = ByteArray(40 + udpLen)
        val buf = ByteBuffer.wrap(packet)

        buf.putInt(0x60000000) // Version=6, TC=0, Flow=0
        buf.putShort(udpLen.toShort())
        buf.put(PROTO_UDP.toByte())
        buf.put(64) // Hop Limit
        buf.put(srcIp)
        buf.put(dstIp)

        // UDP header
        buf.putShort(srcPort.toShort())
        buf.putShort(dstPort.toShort())
        buf.putShort(udpLen.toShort())
        buf.putShort(0) // Checksum placeholder
        buf.put(payload)

        // IPv6 UDP checksum is mandatory (RFC 8200)
        val checksum = ipv6PseudoChecksum(srcIp, dstIp, PROTO_UDP, packet, 40, udpLen)
        packet[46] = ((checksum ushr 8) and 0xFF).toByte()
        packet[47] = (checksum and 0xFF).toByte()

        return packet
    }

    private fun internetChecksum(data: ByteArray, offset: Int, length: Int): Int {
        var sum = 0L
        var i = offset
        val end = offset + length
        while (i + 1 < end) {
            sum += ((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) {
            sum += (data[i].toInt() and 0xFF) shl 8
        }
        while ((sum ushr 16) != 0L) {
            sum = (sum and 0xFFFF) + (sum ushr 16)
        }
        return (sum.inv() and 0xFFFF).toInt()
    }

    private fun ipv6PseudoChecksum(
        srcIp: ByteArray,
        dstIp: ByteArray,
        proto: Int,
        payload: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        var sum = 0L
        for (i in 0 until 16 step 2) {
            sum += ((srcIp[i].toInt() and 0xFF) shl 8) or (srcIp[i + 1].toInt() and 0xFF)
            sum += ((dstIp[i].toInt() and 0xFF) shl 8) or (dstIp[i + 1].toInt() and 0xFF)
        }
        sum += (length ushr 16) and 0xFFFF
        sum += length and 0xFFFF
        sum += proto

        var i = offset
        val end = offset + length
        while (i + 1 < end) {
            sum += ((payload[i].toInt() and 0xFF) shl 8) or (payload[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) {
            sum += (payload[i].toInt() and 0xFF) shl 8
        }
        while ((sum ushr 16) != 0L) {
            sum = (sum and 0xFFFF) + (sum ushr 16)
        }
        val folded = (sum.inv() and 0xFFFF).toInt()
        return if (folded == 0) 0xFFFF else folded
    }
}
