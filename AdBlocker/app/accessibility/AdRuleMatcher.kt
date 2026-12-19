package com.adblocker.app.accessibility

/**
 * Safe splash ad rule matcher inspired by scoping/priority concepts.
 *
 * Guarantees:
 * - Strictly requires packageName to be in user-authorized packages.
 * - Prioritizes exact rules over fallback rules.
 * - Enforces both per-rule and per-package cooldowns to avoid repeated triggers.
 * - Enforces testedOnly by default so untested rules do not trigger unexpectedly.
 */
data class AdRule(
    val id: String,
    val name: String,
    val packageName: String,
    val activityIds: List<String> = emptyList(),
    val adKeyword: String? = null,
    val closeViewId: String? = null,
    val closeTextPrefix: String? = null,
    val exact: Boolean = true,
    val tested: Boolean = false,
    val enabled: Boolean = true,
    val cooldownMs: Long = 2000L,
)

data class NodeInfo(
    val id: String,
    val text: String,
    val desc: String = "",
    val clickable: Boolean,
    val visible: Boolean,
)

class AdRuleMatcher(
    private val packageCooldownMs: Long = 1500L,
) {
    private val lastRuleTriggeredAt = HashMap<String, Long>()
    private val lastPackageTriggeredAt = HashMap<String, Long>()

    fun match(
        packageName: String,
        activityId: String,
        nodes: List<NodeInfo>,
        rules: List<AdRule>,
        authorizedPackages: Set<String>,
        allowFallback: Boolean,
        testedOnly: Boolean,
        nowMs: Long = System.currentTimeMillis(),
    ): Pair<AdRule, Int>? {
        if (packageName.isBlank() || packageName !in authorizedPackages) return null

        val pkgLast = lastPackageTriggeredAt[packageName]
        if (pkgLast != null && nowMs - pkgLast < packageCooldownMs) return null

        val candidates = ArrayList<Pair<AdRule, Int>>()
        for (rule in rules) {
            if (!rule.enabled) continue
            if (rule.packageName != packageName && rule.packageName != "*") continue
            if (rule.activityIds.isNotEmpty() && rule.activityIds.none { it == activityId || activityId.endsWith(it) }) {
                continue
            }
            if (!rule.exact && !allowFallback) continue
            if (testedOnly && !rule.tested) continue

            // Must specify at least one explicit target selector so rules cannot click arbitrary nodes.
            if (rule.closeViewId.isNullOrBlank() && rule.closeTextPrefix.isNullOrBlank()) continue

            val effectiveCooldown = rule.cooldownMs.coerceAtLeast(500L)
            val lastTs = lastRuleTriggeredAt[rule.id]
            if (lastTs != null && nowMs - lastTs < effectiveCooldown) continue

            val keyword = rule.adKeyword?.trim().orEmpty()
            if (keyword.isNotEmpty() && nodes.none {
                    it.visible && (it.text.contains(keyword) || it.desc.contains(keyword))
                }
            ) {
                continue
            }

            val index = nodes.indexOfFirst { node ->
                node.visible && node.clickable &&
                    (rule.closeViewId.isNullOrBlank() || node.id == rule.closeViewId) &&
                    (rule.closeTextPrefix.isNullOrBlank() ||
                        node.text.startsWith(rule.closeTextPrefix) ||
                        node.desc.startsWith(rule.closeTextPrefix))
            }
            if (index >= 0) {
                candidates.add(rule to index)
            }
        }

        if (candidates.isEmpty()) return null
        return candidates.sortedBy { if (it.first.exact) 0 else 1 }.first()
    }

    fun recordTriggered(ruleId: String, packageName: String, nowMs: Long = System.currentTimeMillis()) {
        lastRuleTriggeredAt[ruleId] = nowMs
        lastPackageTriggeredAt[packageName] = nowMs
    }

    fun clearCooldowns() {
        lastRuleTriggeredAt.clear()
        lastPackageTriggeredAt.clear()
    }
}
