package com.adblocker.app.vpn

import android.net.VpnService
import com.adblocker.app.database.AppSettingsState
import com.adblocker.app.rules.RuleRepository
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket

/**
 * Local UDP DNS proxy that evaluates RuleRepository first and forwards permitted
 * queries to the configured primary/fallback upstream DNS server via VpnService.protect().
 *
 * When an upstream UDP response sets TC=1 (truncated), it retries over upstream TCP DNS.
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
        val action: String, // "blocked" | "allowed" | "error"
        val source: String,
        val detail: String = "",
    )

    @Volatile
    var upstreamHost: String = AppSettingsState.DEFAULT_UPSTREAM_HOST

    @Volatile
    var fallbackUpstreamHost: String = AppSettingsState.DEFAULT_FALLBACK_UPSTREAM_HOST

    @Volatile
    var upstreamPort: Int = 53

    fun updateUpstreams(primary: String, fallback: String) {
        upstreamHost = sanitizeUpstream(primary, AppSettingsState.DEFAULT_UPSTREAM_HOST)
        fallbackUpstreamHost = sanitizeUpstream(fallback, AppSettingsState.DEFAULT_FALLBACK_UPSTREAM_HOST)
    }

    fun handleDnsQuery(queryPayload: ByteArray): HandleOutcome {
        val question = DnsPacketParser.parseFirstQuestion(queryPayload)
            ?: return HandleOutcome(
                responsePayload = DnsPacketParser.buildServFailResponse(queryPayload),
                domain = "",
                matchedRule = null,
                action = "error",
                source = "invalid",
                detail = "异常 DNS 请求报文",
            )

        val decision = ruleRepository.evaluate(question.name)
        if (decision.blocked) {
            val blockedReply = DnsPacketParser.buildBlockedDnsResponse(queryPayload, question)
            return HandleOutcome(
                responsePayload = blockedReply,
                domain = question.name,
                matchedRule = decision.matchedRule,
                action = "blocked",
                source = decision.source,
                detail = "命中拦截规则",
            )
        }

        val candidates = listOf(upstreamHost, fallbackUpstreamHost)
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()

        var lastError = "上游 DNS 超时或不可达"
        for (host in candidates) {
            when (val res = forwardUdp(queryPayload, host)) {
                is UpstreamResult.Success -> {
                    return HandleOutcome(
                        responsePayload = res.payload,
                        domain = question.name,
                        matchedRule = decision.matchedRule,
                        action = "allowed",
                        source = decision.source,
                        detail = if (res.usedTcpFallback) "放行至 $host（TCP 回退）" else "放行至 $host",
                    )
                }
                is UpstreamResult.Failure -> {
                    lastError = "$host: ${res.reason}"
                }
            }
        }

        return HandleOutcome(
            responsePayload = DnsPacketParser.buildServFailResponse(queryPayload),
            domain = question.name,
            matchedRule = decision.matchedRule,
            action = "error",
            source = "upstream_error",
            detail = lastError,
        )
    }

    private sealed class UpstreamResult {
        data class Success(val payload: ByteArray, val usedTcpFallback: Boolean) : UpstreamResult()
        data class Failure(val reason: String) : UpstreamResult()
    }

    private fun forwardUdp(queryPayload: ByteArray, host: String): UpstreamResult {
        val socket = DatagramSocket()
        return try {
            if (!vpnService.protect(socket)) {
                return UpstreamResult.Failure("VpnService.protect 失败")
            }
            socket.soTimeout = timeoutMs
            val addr = InetAddress.getByName(host)
            socket.send(DatagramPacket(queryPayload, queryPayload.size, addr, upstreamPort))
            val buf = ByteArray(4096)
            val resp = DatagramPacket(buf, buf.size)
            socket.receive(resp)
            val data = buf.copyOf(resp.length)
            if (!isMatchingDnsResponse(queryPayload, data)) {
                return UpstreamResult.Failure("上游响应事务 ID 不匹配")
            }
            val truncated = (data[2].toInt() and 0x02) != 0
            if (truncated) {
                val tcpData = forwardTcp(queryPayload, host)
                if (tcpData != null && isMatchingDnsResponse(queryPayload, tcpData)) {
                    UpstreamResult.Success(tcpData, usedTcpFallback = true)
                } else {
                    UpstreamResult.Success(data, usedTcpFallback = false)
                }
            } else {
                UpstreamResult.Success(data, usedTcpFallback = false)
            }
        } catch (e: IOException) {
            UpstreamResult.Failure(e.message ?: "UDP 请求失败")
        } finally {
            socket.close()
        }
    }

    private fun forwardTcp(queryPayload: ByteArray, host: String): ByteArray? {
        val socket = Socket()
        return try {
            if (!vpnService.protect(socket)) return null
            socket.connect(InetSocketAddress(host, upstreamPort), timeoutMs)
            socket.soTimeout = timeoutMs
            val out = socket.getOutputStream()
            out.write((queryPayload.size ushr 8) and 0xFF)
            out.write(queryPayload.size and 0xFF)
            out.write(queryPayload)
            out.flush()

            val input = DataInputStream(socket.getInputStream())
            val len = input.readUnsignedShort()
            if (len < 12 || len > 65535) return null
            ByteArray(len).also { input.readFully(it) }
        } catch (_: IOException) {
            null
        } finally {
            socket.close()
        }
    }

    private fun isMatchingDnsResponse(query: ByteArray, response: ByteArray): Boolean {
        return query.size >= 12 &&
            response.size >= 12 &&
            query[0] == response[0] &&
            query[1] == response[1] &&
            (response[2].toInt() and 0x80) != 0
    }

    companion object {
        private val RESERVED_VIRTUAL_DNS = setOf(
            DnsVpnService.VPN_DNS_V4,
            DnsVpnService.VPN_DNS_V6,
        )

        fun sanitizeUpstream(raw: String, fallback: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty() || trimmed in RESERVED_VIRTUAL_DNS) return fallback
            return trimmed
        }
    }
}
