package li.gkd.app.dns

import android.net.VpnService
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException

/**
 * Forwards permitted DNS queries to the user-configured upstream DNS server.
 * Supports UDP DNS, TCP DNS (2-byte length prefix), explicit timeouts, and
 * VpnService.protect() to prevent routing loops.
 */
class DnsUpstreamForwarder(
    private val vpnService: VpnService,
    private val timeoutMs: Int = 3500,
) {
    @Volatile
    private var upstreamHost: String = "223.5.5.5"

    @Volatile
    private var upstreamPort: Int = 53

    fun setUpstream(host: String, port: Int = 53) {
        upstreamHost = host.trim().ifEmpty { "223.5.5.5" }
        upstreamPort = port.coerceIn(1, 65535)
    }

    fun forwardUdp(queryPayload: ByteArray): ByteArray? {
        val socket = DatagramSocket()
        return try {
            if (!vpnService.protect(socket)) {
                throw IOException("Failed to protect UDP DNS socket from VPN routing")
            }
            socket.soTimeout = timeoutMs
            val address = InetAddress.getByName(upstreamHost)
            val reqPacket = DatagramPacket(queryPayload, queryPayload.size, address, upstreamPort)
            socket.send(reqPacket)

            val responseBuf = ByteArray(4096)
            val respPacket = DatagramPacket(responseBuf, responseBuf.size)
            socket.receive(respPacket)
            val result = responseBuf.copyOf(respPacket.length)

            // If upstream response is truncated (TC=1), transparently retry over TCP DNS
            val isTruncated = result.size >= 4 && ((result[2].toInt() and 0x02) != 0)
            if (isTruncated) {
                forwardTcp(queryPayload) ?: result
            } else {
                result
            }
        } catch (_: SocketTimeoutException) {
            null
        } catch (_: IOException) {
            null
        } finally {
            socket.close()
        }
    }

    fun forwardTcp(queryPayload: ByteArray): ByteArray? {
        val socket = Socket()
        return try {
            if (!vpnService.protect(socket)) {
                throw IOException("Failed to protect TCP DNS socket from VPN routing")
            }
            socket.connect(InetSocketAddress(upstreamHost, upstreamPort), timeoutMs)
            socket.soTimeout = timeoutMs

            val framed = DnsWireCodec.wrapTcpFrame(queryPayload)
            socket.getOutputStream().apply {
                write(framed)
                flush()
            }

            val input = DataInputStream(socket.getInputStream())
            val length = input.readUnsignedShort()
            if (length <= 0 || length > 65535) return null
            val response = ByteArray(length)
            input.readFully(response)
            response
        } catch (_: SocketTimeoutException) {
            null
        } catch (_: IOException) {
            null
        } finally {
            try {
                socket.close()
            } catch (_: IOException) {
                // Ignore close errors
            }
        }
    }
}
