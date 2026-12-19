package com.adblocker.app.rules

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.ConcurrentHashMap

data class PresetRuleLibrary(
    val id: String,
    val name: String,
    val url: String,
    val description: String,
)

data class RuleConflict(
    val domain: String,
    val whitelistRule: String,
    val blacklistRule: String,
)

data class RuleMatchDecision(
    val blocked: Boolean,
    val matchedRule: String?,
    val source: String, // "whitelist" | "blacklist" | "subscription" | "upstream"
)

/**
 * Thread-safe DNS rule repository enforcing strict priority:
 * whitelist > user blacklist > subscription rules > forward to upstream.
 */
class RuleRepository {
    val presetLibraries: List<PresetRuleLibrary> = listOf(
        PresetRuleLibrary(
            id = "adguard-dns-filter",
            name = "AdGuard DNS Filter",
            url = "https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt",
            description = "AdGuard 官方综合 DNS 广告与追踪器过滤规则库（ABP 语法）",
        ),
        PresetRuleLibrary(
            id = "oisd-small",
            name = "OISD Small",
            url = "https://small.oisd.nl/",
            description = "OISD 精简版规则库，适合移动设备低内存运行",
        ),
        PresetRuleLibrary(
            id = "oisd-big",
            name = "OISD Big",
            url = "https://big.oisd.nl/",
            description = "OISD 完整版规则库，覆盖更广的广告与追踪域名",
        ),
    )

    private val exactWhitelist = ConcurrentHashMap.newKeySet<String>()
    private val wildcardWhitelist = ConcurrentHashMap.newKeySet<String>()
    private val exactBlacklist = ConcurrentHashMap.newKeySet<String>()
    private val wildcardBlacklist = ConcurrentHashMap.newKeySet<String>()
    private val exactSubscription = ConcurrentHashMap.newKeySet<String>()
    private val wildcardSubscription = ConcurrentHashMap.newKeySet<String>()

    private val versionFlow = MutableStateFlow<String?>(null)
    val activeVersion: StateFlow<String?> = versionFlow

    private val ruleCountFlow = MutableStateFlow(0)
    val activeRuleCount: StateFlow<Int> = ruleCountFlow

    fun replaceUserLists(blacklist: List<String>, whitelist: List<String>) {
        exactBlacklist.clear()
        wildcardBlacklist.clear()
        exactWhitelist.clear()
        wildcardWhitelist.clear()
        blacklist.forEach { addNormalized(it, exactBlacklist, wildcardBlacklist) }
        whitelist.forEach { addNormalized(it, exactWhitelist, wildcardWhitelist) }
        recomputeCount()
    }

    fun replaceSubscriptionRules(blockDomains: List<String>, allowDomains: List<String>, version: String?) {
        val nextExactBlock = HashSet<String>()
        val nextWildBlock = HashSet<String>()
        blockDomains.forEach { addNormalized(it, nextExactBlock, nextWildBlock) }
        allowDomains.forEach { addNormalized(it, exactWhitelist, wildcardWhitelist) }

        exactSubscription.clear()
        wildcardSubscription.clear()
        exactSubscription.addAll(nextExactBlock)
        wildcardSubscription.addAll(nextWildBlock)
        versionFlow.value = version
        recomputeCount()
    }

    fun evaluate(rawDomain: String): RuleMatchDecision {
        val domain = rawDomain.trim().trimEnd('.').lowercase()
        if (domain.isEmpty()) return RuleMatchDecision(false, null, "upstream")

        findMatchingRule(domain, exactWhitelist, wildcardWhitelist)?.let {
            return RuleMatchDecision(blocked = false, matchedRule = it, source = "whitelist")
        }
        findMatchingRule(domain, exactBlacklist, wildcardBlacklist)?.let {
            return RuleMatchDecision(blocked = true, matchedRule = it, source = "blacklist")
        }
        findMatchingRule(domain, exactSubscription, wildcardSubscription)?.let {
            return RuleMatchDecision(blocked = true, matchedRule = it, source = "subscription")
        }
        return RuleMatchDecision(blocked = false, matchedRule = null, source = "upstream")
    }

    fun detectConflicts(): List<RuleConflict> {
        val conflicts = mutableListOf<RuleConflict>()
        val allWhite = exactWhitelist + wildcardWhitelist.map { "*.$it" }
        val allBlock = exactBlacklist + wildcardBlacklist.map { "*.$it" } +
            exactSubscription + wildcardSubscription.map { "*.$it" }
        for (white in allWhite) {
            val whiteClean = white.removePrefix("*.")
            for (block in allBlock) {
                val blockClean = block.removePrefix("*.")
                if (whiteClean == blockClean || whiteClean.endsWith(".$blockClean") || blockClean.endsWith(".$whiteClean")) {
                    conflicts.add(RuleConflict(domain = whiteClean, whitelistRule = white, blacklistRule = block))
                }
            }
        }
        return conflicts.distinctBy { "${it.whitelistRule}|${it.blacklistRule}" }
    }

    private fun addNormalized(raw: String, exactSet: MutableSet<String>, wildcardSet: MutableSet<String>) {
        val trimmed = raw.trim().lowercase()
            .removePrefix("||")
            .substringBefore("^")
            .substringBefore("$")
            .trimEnd('.')
        if (trimmed.isEmpty()) return
        if (trimmed.startsWith("*.")) {
            val base = trimmed.removePrefix("*.")
            if (isValidDomain(base)) wildcardSet.add(base)
        } else if (isValidDomain(trimmed)) {
            exactSet.add(trimmed)
        }
    }

    private fun findMatchingRule(
        domain: String,
        exactSet: Set<String>,
        wildcardSet: Set<String>,
    ): String? {
        if (domain in exactSet) return domain
        var candidate = domain
        while (candidate.contains('.')) {
            if (candidate in wildcardSet) return "*.$candidate"
            candidate = candidate.substringAfter('.')
        }
        return null
    }

    private fun recomputeCount() {
        ruleCountFlow.value =
            exactWhitelist.size + wildcardWhitelist.size +
                exactBlacklist.size + wildcardBlacklist.size +
                exactSubscription.size + wildcardSubscription.size
    }

    companion object {
        private val DOMAIN_REGEX = Regex("^(?!-)[a-z0-9-]{1,63}(?<!-)(\\.(?!-)[a-z0-9-]{1,63}(?<!-))+$")

        fun isValidDomain(domain: String): Boolean =
            domain.length in 3..253 && DOMAIN_REGEX.matches(domain)
    }
}
