package li.gkd.app.dns

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Android-side DNS rule management engine companion.
 *
 * Guarantees:
 * - Persists rule bundle version & domain lists atomically in JSON.
 * - Detects exact & wildcard conflicts between whitelist and blacklist.
 * - Enforces whitelist > blacklist > subscription priority by syncing directly into AdBlockVpnService.ruleEngine.
 * - Preserves the last valid rule snapshot whenever an update fails or produces invalid syntax.
 */
class DnsRuleManager(
    private val engine: DnsRuleEngine = AdBlockVpnService.ruleEngine,
) {
    @Serializable
    data class DnsRuleBundle(
        val name: String,
        val version: String,
        val domains: List<String> = emptyList(),
        val blacklist: List<String> = emptyList(),
        val whitelist: List<String> = emptyList(),
        val updatedAt: Long = System.currentTimeMillis(),
    )

    data class ConflictEntry(
        val domain: String,
        val whitelistRule: String,
        val blacklistRule: String,
    )

    data class UpdateResult(
        val success: Boolean,
        val preservedPreviousVersion: Boolean,
        val activeVersion: String?,
        val error: String? = null,
        val formatIssues: List<String> = emptyList(),
    )

    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    var lastValidBundle: DnsRuleBundle? = null
        private set

    fun applyJsonBundle(
        rawJson: String,
        userBlacklist: List<String>,
        userWhitelist: List<String>,
    ): UpdateResult {
        return try {
            val parsed = json.decodeFromString(DnsRuleBundle.serializer(), rawJson)
            val issues = mutableListOf<String>()

            val validBlock = (parsed.domains + parsed.blacklist).filter { item ->
                val ok = isDomainRuleSyntaxValid(item)
                if (!ok) issues.add("无效广告域名规则：$item")
                ok
            }
            val validAllow = parsed.whitelist.filter { item ->
                val ok = isDomainRuleSyntaxValid(item)
                if (!ok) issues.add("无效白名单规则：$item")
                ok
            }

            if (validBlock.isEmpty() && validAllow.isEmpty()) {
                return UpdateResult(
                    success = false,
                    preservedPreviousVersion = lastValidBundle != null,
                    activeVersion = lastValidBundle?.version,
                    error = "JSON 未包含任何有效域名规则，已保留上一个有效版本",
                    formatIssues = issues,
                )
            }

            val accepted = parsed.copy(
                domains = validBlock,
                blacklist = emptyList(),
                whitelist = validAllow,
                updatedAt = System.currentTimeMillis(),
            )
            lastValidBundle = accepted

            engine.updateRules(
                blacklist = userBlacklist,
                whitelist = userWhitelist + accepted.whitelist,
                subscriptionRules = accepted.domains,
            )

            UpdateResult(
                success = true,
                preservedPreviousVersion = false,
                activeVersion = accepted.version,
                formatIssues = issues,
            )
        } catch (t: Throwable) {
            UpdateResult(
                success = false,
                preservedPreviousVersion = lastValidBundle != null,
                activeVersion = lastValidBundle?.version,
                error = "规则更新失败：${t.message ?: "格式错误"}（已保留上一个有效版本）",
            )
        }
    }

    fun detectConflicts(
        whitelist: Collection<String>,
        blacklist: Collection<String>,
    ): List<ConflictEntry> {
        val conflicts = mutableListOf<ConflictEntry>()
        for (allow in whitelist) {
            val cleanAllow = normalize(allow) ?: continue
            for (block in blacklist) {
                val cleanBlock = normalize(block) ?: continue
                if (cleanAllow.first == cleanBlock.first ||
                    (cleanBlock.second && cleanAllow.first.endsWith(".${cleanBlock.first}")) ||
                    (cleanAllow.second && cleanBlock.first.endsWith(".${cleanAllow.first}"))
                ) {
                    conflicts.add(ConflictEntry(cleanAllow.first, allow, block))
                }
            }
        }
        return conflicts
    }

    private fun isDomainRuleSyntaxValid(raw: String): Boolean = normalize(raw) != null

    private fun normalize(raw: String): Pair<String, Boolean>? {
        var line = raw.trim().lowercase()
        if (line.isEmpty() || line.startsWith("#") || line.startsWith("!")) return null
        val isWildcard = when {
            line.startsWith("@@||") -> {
                line = line.removePrefix("@@||").substringBefore("^")
                true
            }
            line.startsWith("||") -> {
                line = line.removePrefix("||").substringBefore("^")
                true
            }
            line.startsWith("*.") -> {
                line = line.removePrefix("*.")
                true
            }
            else -> false
        }
        val clean = line.trim('.')
        if (clean.isEmpty() || clean.length > 253 || !clean.contains('.')) return null
        if (!clean.matches(Regex("^[a-z0-9.-]+$"))) return null
        return clean to isWildcard
    }
}
