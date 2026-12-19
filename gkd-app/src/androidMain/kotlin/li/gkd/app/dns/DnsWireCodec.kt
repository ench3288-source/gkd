package li.gkd.app.dns

import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets

/**
 * Pure Kotlin RFC 1035 DNS wire-format codec.
 * Supports IPv4 (A) and IPv6 (AAAA) queries, compression-pointer loop protection,
 * and blocked response synthesis (0.0.0.0, ::, or NXDOMAIN).
 */
object DnsWireCodec {
    const val TYPE_A = 1
    const val TYPE_AAAA = 28
    const val CLASS_IN = 1

    const val RCODE_NOERROR = 0
    const val RCODE_NXDOMAIN = 3

    enum class BlockMode {
        ZERO_IP,
        NXDOMAIN,
    }

    data class DnsQuestion(
        val name: String,
        val type: Int,
        val qClass: Int,
    )

    data class ParsedQuery(
        val transactionId: Int,
        val recursionDesired: Boolean,
        val question: DnsQuestion,
    )

    fun parseFirstQuery(packet: ByteArray): ParsedQuery? {
        if (packet.size < 12) return null
        val id = ((packet[0].toInt() and 0xFF) shl 8) or (packet[1].toInt() and 0xFF)
        val flags = ((packet[2].toInt() and 0xFF) shl 8) or (packet[3].toInt() and 0xFF)
        val isResponse = (flags and 0x8000) != 0
        if (isResponse) return null

        val qdCount = ((packet[4].toInt() and 0xFF) shl 8) or (packet[5].toInt() and 0xFF)
        if (qdCount < 1) return null

        val decoded = decodeName(packet, 12) ?: return null
        val cursor = decoded.second
        if (cursor + 4 > packet.size) return null

        val type = ((packet[cursor].toInt() and 0xFF) shl 8) or (packet[cursor + 1].toInt() and 0xFF)
        val qClass = ((packet[cursor + 2].toInt() and 0xFF) shl 8) or (packet[cursor + 3].toInt() and 0xFF)
        val rd = (flags and 0x0100) != 0

        return ParsedQuery(
            transactionId = id,
            recursionDesired = rd,
            question = DnsQuestion(decoded.first, type, qClass),
        )
    }

    fun decodeName(packet: ByteArray, startOffset: Int): Pair<String, Int>? {
        val labels = ArrayList<String>()
        var cursor = startOffset
        var nextOffset = -1
        var jumps = 0

        while (cursor < packet.size) {
            val len = packet[cursor].toInt() and 0xFF
            if (len == 0) {
                if (nextOffset == -1) nextOffset = cursor + 1
                break
            }
            // Compression pointer
            if ((len and 0xC0) == 0xC0) {
                if (cursor + 1 >= packet.size) return null
                jumps++
                if (jumps > 16) return null // Prevent infinite compression loops
                val ptr = ((len and 0x3F) shl 8) or (packet[cursor + 1].toInt() and 0xFF)
                if (ptr >= packet.size) return null
                if (nextOffset == -1) nextOffset = cursor + 2
                cursor = ptr
                continue
            }
            if (len > 63 || cursor + 1 + len > packet.size) return null
            labels.add(String(packet, cursor + 1, len, StandardCharsets.UTF_8))
            cursor += 1 + len
        }

        if (nextOffset == -1) return null
        return labels.joinToString(".").lowercase() to nextOffset
    }

    fun encodeName(domain: String): ByteArray {
        val clean = domain.trim().lowercase().trimEnd('.')
        if (clean.isEmpty()) return byteArrayOf(0)
        val parts = clean.split('.')
        val out = ArrayList<Byte>(clean.length + 2)
        for (label in parts) {
            val bytes = label.toByteArray(StandardCharsets.UTF_8)
            require(bytes.size in 1..63) { "Invalid DNS label length" }
            out.add(bytes.size.toByte())
            for (b in bytes) out.add(b)
        }
        out.add(0)
        return out.toByteArray()
    }

    fun buildBlockedResponse(
        query: ParsedQuery,
        mode: BlockMode = BlockMode.ZERO_IP,
        ttlSeconds: Int = 60,
    ): ByteArray {
        val qname = encodeName(query.question.name)
        val zeroA = mode == BlockMode.ZERO_IP && query.question.type == TYPE_A
        val zeroAAAA = mode == BlockMode.ZERO_IP && query.question.type == TYPE_AAAA
        val returnAnswer = zeroA || zeroAAAA
        val rdataLen = when {
            zeroA -> 4
            zeroAAAA -> 16
            else -> 0
        }
        val answerSize = if (returnAnswer) 12 + rdataLen else 0
        val buf = ByteBuffer.allocate(12 + qname.size + 4 + answerSize)

        buf.putShort(query.transactionId.toShort())
        val rcode = if (returnAnswer) RCODE_NOERROR else RCODE_NXDOMAIN
        val flags = 0x8080 or (if (query.recursionDesired) 0x0100 else 0) or rcode
        buf.putShort(flags.toShort())
        buf.putShort(1) // QDCOUNT
        buf.putShort(if (returnAnswer) 1 else 0) // ANCOUNT
        buf.putShort(0) // NSCOUNT
        buf.putShort(0) // ARCOUNT

        buf.put(qname)
        buf.putShort(query.question.type.toShort())
        buf.putShort(query.question.qClass.toShort())

        if (returnAnswer) {
            buf.putShort(0xC00C.toShort()) // Pointer to QNAME at offset 12
            buf.putShort(query.question.type.toShort())
            buf.putShort(CLASS_IN.toShort())
            buf.putInt(ttlSeconds)
            buf.putShort(rdataLen.toShort())
            buf.put(ByteArray(rdataLen)) // 0.0.0.0 or ::
        }
        return buf.array()
    }

    fun wrapTcpFrame(payload: ByteArray): ByteArray {
        val framed = ByteArray(2 + payload.size)
        framed[0] = ((payload.size ushr 8) and 0xFF).toByte()
        framed[1] = (payload.size and 0xFF).toByte()
        System.arraycopy(payload, 0, framed, 2, payload.size)
        return framed
    }
}
