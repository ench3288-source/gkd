package com.adblocker.app.rules

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/**
 * Fetches, validates, and atomically applies ABP / Hosts / plain domain lists.
 * If an update fails or yields zero valid rules, the last valid version is preserved.
 */
class RuleUpdater(
    private val repository: RuleRepository,
    private val timeoutMs: Int = 8000,
) {
    data class ParsedList(
        val title: String?,
        val version: String?,
        val blockDomains: List<String>,
        val allowDomains: List<String>,
        val formatIssues: List<String>,
    )

    data class UpdateResult(
        val success: Boolean,
        val preservedPreviousVersion: Boolean,
        val version: String?,
        val ruleCount: Int,
        val error: String? = null,
    )

    @Volatile
    private var lastValid: ParsedList? = null

    suspend fun updateFromUrl(urlString: String): UpdateResult = withContext(Dispatchers.IO) {
        try {
            val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                requestMethod = "GET"
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                conn.disconnect()
                return@withContext rollback("HTTP $code，已保留上一有效版本")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            applyRawContent(body)
        } catch (e: Exception) {
            rollback(e.message ?: "网络请求失败，已保留上一有效版本")
        }
    }

    fun applyRawContent(rawText: String): UpdateResult {
        val parsed = parseAbpOrHosts(rawText)
        val total = parsed.blockDomains.size + parsed.allowDomains.size
        if (total == 0) {
            return rollback("未解析到有效规则，已保留上一有效版本")
        }
        lastValid = parsed
        repository.replaceSubscriptionRules(parsed.blockDomains, parsed.allowDomains, parsed.version)
        return UpdateResult(
            success = true,
            preservedPreviousVersion = false,
            version = parsed.version,
            ruleCount = total,
        )
    }

    fun parseAbpOrHosts(rawText: String): ParsedList {
        var title: String? = null
        var version: String? = null
        val block = LinkedHashSet<String>()
        val allow = LinkedHashSet<String>()
        val issues = mutableListOf<String>()

        rawText.lineSequence().forEachIndexed { idx, rawLine ->
            val line = rawLine.trim()
            if (line.isEmpty()) return@forEachIndexed
            if (line.startsWith("!")) {
                if (line.startsWith("! Title:", ignoreCase = true)) {
                    title = line.substringAfter(":").trim()
                } else if (line.startsWith("! Version:", ignoreCase = true)) {
                    version = line.substringAfter(":").trim()
                }
                return@forEachIndexed
            }
            if (line.startsWith("#") || line.startsWith("[")) return@forEachIndexed
            // Skip cosmetic and regex filters cleanly
            if (line.contains("##") || line.contains("#@#") || (line.startsWith("/") && line.endsWith("/"))) {
                return@forEachIndexed
            }

            val withoutModifiers = line.substringBefore("$").trim()
            if (withoutModifiers.startsWith("@@||")) {
                val domain = withoutModifiers.removePrefix("@@||").substringBefore("^").trim()
                if (RuleRepository.isValidDomain(domain)) allow.add(domain)
                else if (issues.size < 20) issues.add("第 ${idx + 1} 行白名单格式无效：$line")
                return@forEachIndexed
            }
            if (withoutModifiers.startsWith("||")) {
                val domain = withoutModifiers.removePrefix("||").substringBefore("^").trim()
                if (RuleRepository.isValidDomain(domain)) block.add("*.$domain")
                else if (issues.size < 20) issues.add("第 ${idx + 1} 行拦截格式无效：$line")
                return@forEachIndexed
            }

            // Hosts format: 0.0.0.0 ad.example.com / 127.0.0.1 ad.example.com
            val parts = withoutModifiers.split(Regex("\\s+"))
            val candidate = if (parts.size >= 2 && (parts[0] == "0.0.0.0" || parts[0] == "127.0.0.1" || parts[0] == "::")) {
                parts[1]
            } else {
                parts[0]
            }
            val cleaned = candidate.removePrefix("*.")
            if (RuleRepository.isValidDomain(cleaned)) {
                block.add(candidate)
            }
        }

        return ParsedList(title, version, block.toList(), allow.toList(), issues)
    }

    private fun rollback(error: String): UpdateResult {
        val prev = lastValid
        return UpdateResult(
            success = false,
            preservedPreviousVersion = prev != null,
            version = prev?.version,
            ruleCount = (prev?.blockDomains?.size ?: 0) + (prev?.allowDomains?.size ?: 0),
            error = error,
        )
    }
}
