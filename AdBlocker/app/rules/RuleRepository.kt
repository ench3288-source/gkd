package com.adblocker.app.rules

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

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
    val sourcePair: String,
)

data class RuleMatchDecision(
    val blocked: Boolean,
    val matchedRule: String?,
    val source: String, // "user_whitelist" | "user_blacklist" | "subscription_whitelist" | "subscription_blacklist" | "upstream"
)

data class RuleCounts(
    val userWhitelist: Int = 0,
    val userBlacklist: Int = 0,
    val subscriptionWhitelist: Int = 0,
    val subscriptionBlacklist: Int = 0,
) {
    val total: Int get() = userWhitelist + userBlacklist + subscriptionWhitelist + subscriptionBlacklist
}

/**
 * Immutable snapshot swapped atomically so DNS evaluation never observes partial
 * updates or stale rules from deleted/replaced subscriptions.
 *
 * Strict priority order:
 * user whitelist > user blacklist > subscription whitelist > subscription blacklist > upstream
 */
private class RuleSnapshot(
    val exactUserAllow: Set<String> = emptySet(),
    val wildcardUserAllow: Set<String> = emptySet(),
    val exactUserBlock: Set<String> = emptySet(),
    val wildcardUserBlock: Set<String> = emptySet(),
    val exactSubAllow: Set<String> = emptySet(),
    val wildcardSubAllow: Set<String> = emptySet(),
    val exactSubBlock: Set<String> = emptySet(),
    val wildcardSubBlock: Set<String> = emptySet(),
) {
    val counts: RuleCounts = RuleCounts(
        userWhitelist = exactUserAllow.size + wildcardUserAllow.size,
        userBlacklist = exactUserBlock.size + wildcardUserBlock.size,
        subscriptionWhitelist = exactSubAllow.size + wildcardSubAllow.size,
        subscriptionBlacklist = exactSubBlock.size + wildcardSubBlock.size,
    )
}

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

    @Volatile
    private var snapshot: RuleSnapshot = RuleSnapshot()

    private val ruleCountFlow = MutableStateFlow(0)
    val activeRuleCount: StateFlow<Int> = ruleCountFlow

    private val ruleCountsFlow = MutableStateFlow(RuleCounts())
    val activeRuleCounts: StateFlow<RuleCounts> = ruleCountsFlow

    private val loadedFromStorageFlow = MutableStateFlow(false)
    val loadedFromStorage: StateFlow<Boolean> = loadedFromStorageFlow

    /**
     * Atomically replaces the entire in-memory rule snapshot from persisted Room data.
     * User whitelist, user blacklist, subscription whitelist, and subscription blacklist
     * are strictly separated so updating/removing one never contaminates another.
     */
    fun rebuildSnapshot(
        userBlacklist: List<String>,
        userWhitelist: List<String>,
        subscriptionBlock: List<String>,
        subscriptionAllow: List<String>,
        markLoadedFromStorage: Boolean = true,
    ) {
        val exactUserAllow = HashSet<String>()
        val wildcardUserAllow = HashSet<String>()
        val exactUserBlock = HashSet<String>()
        val wildcardUserBlock = HashSet<String>()
        val exactSubAllow = HashSet<String>()
        val wildcardSubAllow = HashSet<String>()
        val exactSubBlock = HashSet<String>()
        val wildcardSubBlock = HashSet<String>()

        userWhitelist.forEach { addNormalized(it, exactUserAllow, wildcardUserAllow) }
        userBlacklist.forEach { addNormalized(it, exactUserBlock, wildcardUserBlock) }
        subscriptionAllow.forEach { addNormalized(it, exactSubAllow, wildcardSubAllow) }
        subscriptionBlock.forEach { addNormalized(it, exactSubBlock, wildcardSubBlock) }

        val next = RuleSnapshot(
            exactUserAllow = exactUserAllow,
            wildcardUserAllow = wildcardUserAllow,
            exactUserBlock = exactUserBlock,
            wildcardUserBlock = wildcardUserBlock,
            exactSubAllow = exactSubAllow,
            wildcardSubAllow = wildcardSubAllow,
            exactSubBlock = exactSubBlock,
            wildcardSubBlock = wildcardSubBlock,
        )
        snapshot = next
        ruleCountsFlow.value = next.counts
        ruleCountFlow.value = next.counts.total
        if (markLoadedFromStorage) {
            loadedFromStorageFlow.value = true
        }
    }

    /**
     * Updates only user lists while preserving currently loaded subscription buckets atomically.
     */
    fun replaceUserLists(blacklist: List<String>, whitelist: List<String>) {
        val cur = snapshot
        val exactUserAllow = HashSet<String>()
        val wildcardUserAllow = HashSet<String>()
        val exactUserBlock = HashSet<String>()
        val wildcardUserBlock = HashSet<String>()

        whitelist.forEach { addNormalized(it, exactUserAllow, wildcardUserAllow) }
        blacklist.forEach { addNormalized(it, exactUserBlock, wildcardUserBlock) }

        val next = RuleSnapshot(
            exactUserAllow = exactUserAllow,
            wildcardUserAllow = wildcardUserAllow,
            exactUserBlock = exactUserBlock,
            wildcardUserBlock = wildcardUserBlock,
            exactSubAllow = cur.exactSubAllow,
            wildcardSubAllow = cur.wildcardSubAllow,
            exactSubBlock = cur.exactSubBlock,
            wildcardSubBlock = cur.wildcardSubBlock,
        )
        snapshot = next
        ruleCountsFlow.value = next.counts
        ruleCountFlow.value = next.counts.total
    }

    fun evaluate(rawDomain: String): RuleMatchDecision {
        val domain = rawDomain.trim().trimEnd('.').lowercase()
        if (domain.isEmpty()) return RuleMatchDecision(false, null, "upstream")

        val snap = snapshot
        findMatchingRule(domain, snap.exactUserAllow, snap.wildcardUserAllow)?.let {
            return RuleMatchDecision(blocked = false, matchedRule = it, source = "user_whitelist")
        }
        findMatchingRule(domain, snap.exactUserBlock, snap.wildcardUserBlock)?.let {
            return RuleMatchDecision(blocked = true, matchedRule = it, source = "user_blacklist")
        }
        findMatchingRule(domain, snap.exactSubAllow, snap.wildcardSubAllow)?.let {
            return RuleMatchDecision(blocked = false, matchedRule = it, source = "subscription_whitelist")
        }
        findMatchingRule(domain, snap.exactSubBlock, snap.wildcardSubBlock)?.let {
            return RuleMatchDecision(blocked = true, matchedRule = it, source = "subscription_blacklist")
        }
        return RuleMatchDecision(blocked = false, matchedRule = null, source = "upstream")
    }

    /**
     * Detects conflicts between allow and block rules using O(N * depth) lookups
     * so large AdGuard/OISD lists do not stall the device.
     */
    fun detectConflicts(maxResults: Int = 50): List<RuleConflict> {
        val snap = snapshot
        val conflicts = ArrayList<RuleConflict>()
        val seen = HashSet<String>()

        fun checkAllowAgainstBlock(
            allowExact: Set<String>,
            allowWild: Set<String>,
            blockExact: Set<String>,
            blockWild: Set<String>,
            pairLabel: String,
        ) {
            val allowEntries = allowExact.asSequence().map { it to it } +
                allowWild.asSequence().map { it to "*.$it" }
            for ((domain, allowRule) in allowEntries) {
                if (conflicts.size >= maxResults) return
                val matchedBlock = findMatchingRule(domain, blockExact, blockWild) ?: continue
                val key = "$allowRule|$matchedBlock|$pairLabel"
                if (seen.add(key)) {
                    conflicts.add(
                        RuleConflict(
                            domain = domain,
                            whitelistRule = allowRule,
                            blacklistRule = matchedBlock,
                            sourcePair = pairLabel,
                        ),
                    )
                }
            }
        }

        checkAllowAgainstBlock(
            snap.exactUserAllow,
            snap.wildcardUserAllow,
            snap.exactUserBlock,
            snap.wildcardUserBlock,
            "用户白名单 vs 用户黑名单",
        )
        checkAllowAgainstBlock(
            snap.exactUserAllow,
            snap.wildcardUserAllow,
            snap.exactSubBlock,
            snap.wildcardSubBlock,
            "用户白名单 vs 订阅黑名单",
        )
        checkAllowAgainstBlock(
            snap.exactSubAllow,
            snap.wildcardSubAllow,
            snap.exactUserBlock,
            snap.wildcardUserBlock,
            "订阅白名单 vs 用户黑名单",
        )
        return conflicts
    }

    private fun addNormalized(raw: String, exactSet: MutableSet<String>, wildcardSet: MutableSet<String>) {
        val trimmed = raw.trim().lowercase().trimEnd('.')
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

    companion object {
        private val DOMAIN_REGEX = Regex("^(?!-)[a-z0-9-]{1,63}(?<!-)(\\.(?!-)[a-z0-9-]{1,63}(?<!-))+$")

        fun normalizeUserDomain(raw: String): String? {
            val trimmed = raw.trim().lowercase().trimEnd('.')
            return if (trimmed.startsWith("*.")) {
                val base = trimmed.removePrefix("*.")
                if (isValidDomain(base)) "*.$base" else null
            } else {
                if (isValidDomain(trimmed)) trimmed else null
            }
        }

        fun isValidDomain(domain: String): Boolean =
            domain.length in 3..253 && DOMAIN_REGEX.matches(domain)
    }
}
