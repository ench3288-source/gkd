package com.adblocker.app.vpn

import android.net.VpnService
import com.adblocker.app.rules.RuleRepository
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket

/**
 * Local DNS proxy that checks RuleRepository first and forwards permitted queries
 * to the user-configured upstream DNS server using VpnService.protect().
 */
class DnsProxy(
    private val vpnService: VpnService,
    private val ruleRepository: RuleRepository,
    private val timeoutMs: Int = 3500,
) {
    data class HandleOutcome(
        val responsePayload: ByteArray?,
        val domain: String,
        val matchedRule: String?,
        val blocked: Boolean,
        val source: String,
    )

    @Volatile
    var upstreamHost: String = "223.5.5.5"

    @Volatile
    var upstreamPort: Int = 53

    fun handleDnsQuery(queryPayload: ByteArray): HandleOutcome {
        val question = DnsPacketParser.parseFirstQuestion(queryPayload)
            ?: return HandleOutcome(null, "", null, false, "invalid")

        val decision = ruleRepository.evaluate(question.name)
        if (decision.blocked) {
            val blockedReply = DnsPacketParser.buildBlockedDnsResponse(queryPayload, question)
            return HandleOutcome(
                responsePayload = blockedReply,
                domain = question.name,
                matchedRule = decision.matchedRule,
                blocked = true,
                source = decision.source,
            )
        }

        val upstreamReply = forwardUdp(queryPayload)
        return HandleOutcome(
            responsePayload = upstreamReply,
            domain = question.name,
            matchedRule = decision.matchedRule,
            blocked = false,
            source = decision.source,
        )
    }

    private fun forwardUdp(queryPayload: ByteArray): ByteArray? {
        val socket = DatagramSocket()
        return try {
            if (!vpnService.protect(socket)) return null
            socket.soTimeout = timeoutMs
            val addr = InetAddress.getByName(upstreamHost)
            socket.send(DatagramPacket(queryPayload, queryPayload.size, addr, upstreamPort))
            val buf = ByteArray(4096)
            val resp = DatagramPacket(buf, buf.size)
            socket.receive(resp)
            val data = buf.copyOf(resp.length)
            // Retry over TCP DNS when truncated bit (TC=1) is set
            val truncated = data.size >= 4 && (data[2].toInt() and 0x02) != 0
            if (truncated) forwardTcp(queryPayload) ?: data else data
        } catch (_: IOException) {
            null
        } finally {
            socket.close()
        }
    }

    private fun forwardTcp(queryPayload: ByteArray): ByteArray? {
        val socket = Socket()
        return try {
            if (!vpnService.protect(socket)) return null
            socket.connect(InetSocketAddress(upstreamHost, upstreamPort), timeoutMs)
            socket.soTimeout = timeoutMs
            val out = socket.getOutputStream()
            out.write((queryPayload.size ushr 8) and 0xFF)
            out.write(queryPayload.size and 0xFF)
            out.write(queryPayload)
            out.flush()

            val input = DataInputStream(socket.getInputStream())
            val len = input.readUnsignedShort()
            ByteArray(len).also { input.readFully(it) }
        } catch (_: IOException) {
            null
        } finally {
            socket.close()
        }
    }
}
