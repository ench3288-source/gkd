package com.adblocker.app.rules

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Fetches and parses Hosts and AdGuard DNS / ABP rule lists.
 *
 * Unsupported syntax (cosmetic rules, regex filters, URL path rules, complex modifiers)
 * is counted and surfaced explicitly rather than silently misparsed.
 */
class RuleUpdater(
    private val timeoutMs: Int = 12_000,
    private val maxResponseBytes: Int = 25 * 1024 * 1024,
) {
    data class ParsedList(
        val title: String?,
        val version: String?,
        val blockDomains: List<String>,
        val allowDomains: List<String>,
        val unsupportedCount: Int,
        val unsupportedSamples: List<String>,
    )

    sealed class FetchParseResult {
        data class Success(val parsed: ParsedList) : FetchParseResult()
        data class Failure(val error: String) : FetchParseResult()
    }

    suspend fun fetchAndParse(urlString: String): FetchParseResult = withContext(Dispatchers.IO) {
        val trimmedUrl = urlString.trim()
        if (!trimmedUrl.startsWith("https://", ignoreCase = true) && !trimmedUrl.startsWith("http://", ignoreCase = true)) {
            return@withContext FetchParseResult.Failure("仅支持 http/https 订阅地址")
        }

        var conn: HttpURLConnection? = null
        try {
            conn = (URL(trimmedUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                requestMethod = "GET"
                setRequestProperty("User-Agent", "AdBlocker-Android/1.0")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                return@withContext FetchParseResult.Failure("HTTP $code，已保留上一有效版本")
            }

            val body = readBoundedUtf8(conn)
                ?: return@withContext FetchParseResult.Failure("规则文件超过 25MB 限制，已保留上一有效版本")

            val parsed = parseAbpOrHosts(body)
            if (parsed.blockDomains.isEmpty() && parsed.allowDomains.isEmpty()) {
                val hint = if (parsed.unsupportedCount > 0) {
                    "未解析到可用域名规则（发现 ${parsed.unsupportedCount} 条不支持的格式）"
                } else {
                    "规则内容为空或格式无效"
                }
                return@withContext FetchParseResult.Failure("$hint，已保留上一有效版本")
            }
            FetchParseResult.Success(parsed)
        } catch (e: Exception) {
            FetchParseResult.Failure("${e.message ?: "网络请求失败"}，已保留上一有效版本")
        } finally {
            conn?.disconnect()
        }
    }

    private fun readBoundedUtf8(conn: HttpURLConnection): String? {
        val contentLength = conn.contentLengthLong
        if (contentLength > maxResponseBytes) return null
        conn.inputStream.use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var total = 0
            while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                total += read
                if (total > maxResponseBytes) return null
                out.write(buf, 0, read)
            }
            return out.toString(Charsets.UTF_8.name())
        }
    }

    fun parseAbpOrHosts(rawText: String): ParsedList {
        var title: String? = null
        var version: String? = null
        val block = LinkedHashSet<String>()
        val allow = LinkedHashSet<String>()
        var unsupportedCount = 0
        val unsupportedSamples = ArrayList<String>()

        fun recordUnsupported(lineNumber: Int, reason: String, line: String) {
            unsupportedCount += 1
            if (unsupportedSamples.size < 10) {
                val clipped = if (line.length > 80) line.take(80) + "…" else line
                unsupportedSamples.add("第 $lineNumber 行（$reason）：$clipped")
            }
        }

        rawText.lineSequence().forEachIndexed { idx, rawLine ->
            val lineNum = idx + 1
            val line = rawLine.trim()
            if (line.isEmpty()) return@forEachIndexed

            if (line.startsWith("!")) {
                if (line.startsWith("! Title:", ignoreCase = true)) {
                    title = line.substringAfter(":").trim().ifEmpty { title }
                } else if (line.startsWith("! Version:", ignoreCase = true)) {
                    version = line.substringAfter(":").trim().ifEmpty { version }
                }
                return@forEachIndexed
            }
            if (line.startsWith("#") || line.startsWith("[")) return@forEachIndexed

            // Cosmetic / scriptlet / CSS rules are NOT supported by DNS filtering.
            if (line.contains("##") || line.contains("#@#") || line.contains("#?#") || line.contains("#$#")) {
                recordUnsupported(lineNum, "元素隐藏规则", line)
                return@forEachIndexed
            }

            // Regex rules are NOT supported by domain-set DNS filtering.
            if (line.startsWith("/") && line.endsWith("/") && line.length >= 2) {
                recordUnsupported(lineNum, "正则规则", line)
                return@forEachIndexed
            }

            // Split optional ABP modifiers ($...)
            val modifierPart = if (line.contains("$")) line.substringAfter("$").trim() else ""
            val baseRule = line.substringBefore("$").trim()
            if (modifierPart.isNotEmpty() && !SUPPORTED_MODIFIERS.contains(modifierPart.lowercase())) {
                recordUnsupported(lineNum, "暂不支持的修饰符 \$$modifierPart", line)
                return@forEachIndexed
            }

            // AdGuard DNS allowlist rule: @@||example.com^
            if (baseRule.startsWith("@@||")) {
                val body = baseRule.removePrefix("@@||")
                if (body.contains("/") || body.contains("*")) {
                    recordUnsupported(lineNum, "含路径或内嵌通配符", line)
                    return@forEachIndexed
                }
                val domain = body.removeSuffix("^").trim().lowercase().trimEnd('.')
                if (RuleRepository.isValidDomain(domain)) {
                    allow.add("*.$domain")
                } else {
                    recordUnsupported(lineNum, "白名单域名无效", line)
                }
                return@forEachIndexed
            }

            // AdGuard DNS block rule: ||example.com^
            if (baseRule.startsWith("||")) {
                val body = baseRule.removePrefix("||")
                if (body.contains("/") || body.contains("*")) {
                    recordUnsupported(lineNum, "含路径或内嵌通配符", line)
                    return@forEachIndexed
                }
                val domain = body.removeSuffix("^").trim().lowercase().trimEnd('.')
                if (RuleRepository.isValidDomain(domain)) {
                    block.add("*.$domain")
                } else {
                    recordUnsupported(lineNum, "黑名单域名无效", line)
                }
                return@forEachIndexed
            }

            // Hosts format: 0.0.0.0 domain.com [# comment]
            val noInlineComment = baseRule.substringBefore("#").trim()
            val parts = noInlineComment.split(WHITESPACE_REGEX)
            if (parts.size >= 2 && parts[0] in HOSTS_SINKHOLE_IPS) {
                val domain = parts[1].lowercase().trimEnd('.')
                if (domain in IGNORED_HOSTS_ENTRIES) return@forEachIndexed
                if (RuleRepository.isValidDomain(domain)) {
                    block.add(domain)
                } else {
                    recordUnsupported(lineNum, "Hosts 域名无效", line)
                }
                return@forEachIndexed
            }

            // Plain domain or leading wildcard (*.example.com)
            if (parts.size == 1) {
                val candidate = parts[0].lowercase().trimEnd('.')
                val isWildcard = candidate.startsWith("*.")
                val bare = if (isWildcard) candidate.removePrefix("*.") else candidate
                if (bare in IGNORED_HOSTS_ENTRIES) return@forEachIndexed
                if (RuleRepository.isValidDomain(bare)) {
                    block.add(if (isWildcard) "*.$bare" else bare)
                } else {
                    recordUnsupported(lineNum, "无法识别的规则格式", line)
                }
                return@forEachIndexed
            }

            recordUnsupported(lineNum, "无法识别的规则格式", line)
        }

        return ParsedList(
            title = title,
            version = version,
            blockDomains = block.toList(),
            allowDomains = allow.toList(),
            unsupportedCount = unsupportedCount,
            unsupportedSamples = unsupportedSamples,
        )
    }

    companion object {
        private val WHITESPACE_REGEX = Regex("\\s+")
        private val HOSTS_SINKHOLE_IPS = setOf("0.0.0.0", "127.0.0.1", "::", "::1")
        private val IGNORED_HOSTS_ENTRIES = setOf(
            "localhost",
            "localhost.localdomain",
            "local",
            "broadcasthost",
            "ip6-localhost",
            "ip6-loopback",
            "ip6-localnet",
            "ip6-mcastprefix",
            "ip6-allnodes",
            "ip6-allrouters",
        )
        private val SUPPORTED_MODIFIERS = setOf("important")
    }
}
