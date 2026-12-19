package com.adblocker.app.accessibility

/**
 * Safe splash ad rule matcher inspired by GKD's scoping/priority ideas without
 * copying GKD's full runtime or rule libraries. Prioritizes exact rules over fallbacks.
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
    val cooldownMs: Long = 1500L,
)

data class NodeInfo(
    val id: String,
    val text: String,
    val clickable: Boolean,
    val visible: Boolean,
)

class AdRuleMatcher {
    private val lastTriggeredAt = HashMap<String, Long>()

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
        if (packageName !in authorizedPackages) return null

        val candidates = mutableListOf<Pair<AdRule, Int>>()
        for (rule in rules) {
            if (!rule.enabled) continue
            if (rule.packageName != packageName && rule.packageName != "*") continue
            if (rule.activityIds.isNotEmpty() && rule.activityIds.none { it == activityId || activityId.endsWith(it) }) {
                continue
            }
            if (!rule.exact && !allowFallback) continue
            if (testedOnly && !rule.tested) continue
            val lastTs = lastTriggeredAt[rule.id]
            if (lastTs != null && nowMs - lastTs < rule.cooldownMs) continue

            val keyword = rule.adKeyword?.trim().orEmpty()
            if (keyword.isNotEmpty() && nodes.none { it.visible && it.text.contains(keyword) }) continue

            val index = nodes.indexOfFirst { node ->
                node.visible && node.clickable &&
                    (rule.closeViewId == null || node.id == rule.closeViewId) &&
                    (rule.closeTextPrefix == null || node.text.startsWith(rule.closeTextPrefix))
            }
            if (index >= 0) {
                candidates.add(rule to index)
            }
        }

        if (candidates.isEmpty()) return null
        // Exact rules always outrank fallback rules
        return candidates.sortedBy { if (it.first.exact) 0 else 1 }.first()
    }

    fun recordTriggered(ruleId: String, nowMs: Long = System.currentTimeMillis()) {
        lastTriggeredAt[ruleId] = nowMs
    }
}
