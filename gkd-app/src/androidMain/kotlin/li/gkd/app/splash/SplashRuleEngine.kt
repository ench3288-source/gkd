package li.gkd.app.splash

/**
 * Standalone, auditable splash-ad selector and rule matcher inspired by GKD's
 * core scoping & priority concepts (package + activity scoping, attribute predicates,
 * exact-first ranking, cooldown throttling) without copying GKD's runtime or rule libraries.
 */
enum class SplashPrecision {
    EXACT,
    FALLBACK,
}

enum class SplashExecutionMode {
    MANUAL_CONFIRM,
    AUTO_SKIP,
}

data class SplashNodeSnapshot(
    val id: String = "",
    val text: String = "",
    val desc: String = "",
    val className: String = "",
    val clickable: Boolean = false,
    val enabled: Boolean = true,
    val visibleToUser: Boolean = true,
)

data class SplashRule(
    val id: String,
    val name: String,
    val targetPackage: String,
    val activityIds: List<String> = emptyList(),
    val adScreenKeyword: String? = null,
    val closeSelector: String,
    val precision: SplashPrecision = SplashPrecision.EXACT,
    val tested: Boolean = false,
    val enabled: Boolean = true,
    val cooldownMs: Long = 1500L,
    val maxTriggersPerLaunch: Int = 1,
)

data class SplashEnginePolicy(
    val serviceEnabled: Boolean,
    val executionMode: SplashExecutionMode = SplashExecutionMode.MANUAL_CONFIRM,
    val authorizedPackages: Set<String> = emptySet(),
    val allowFallbackRules: Boolean = false,
    val testedRulesOnly: Boolean = true,
    val splashWindowMs: Long = 5000L,
)

data class SplashMatchResult(
    val rule: SplashRule,
    val precision: SplashPrecision,
    val specificityScore: Int,
    val nodeIndex: Int,
    val nodeSnapshot: SplashNodeSnapshot,
    val reason: String,
)

sealed class SplashEvaluation {
    data object ServiceDisabled : SplashEvaluation()
    data class ScopeNotAuthorized(val packageName: String) : SplashEvaluation()
    data class OutsideSplashWindow(val elapsedMs: Long, val windowMs: Long) : SplashEvaluation()
    data class NoMatch(val skippedUntested: Int, val skippedFallback: Int) : SplashEvaluation()
    data class Throttled(val ruleName: String) : SplashEvaluation()
    data class AwaitingManualConfirm(val match: SplashMatchResult) : SplashEvaluation()
    data class AutoSkipReady(val match: SplashMatchResult) : SplashEvaluation()
}

data class SelectorPredicate(
    val field: String,
    val operator: String,
    val value: String,
)

data class ParsedSelector(
    val className: String?,
    val predicates: List<SelectorPredicate>,
)

class SplashRuleEngine {
    private val allowedFields = setOf(
        "id",
        "text",
        "text.length",
        "desc",
        "desc.length",
        "className",
        "clickable",
        "enabled",
        "visibleToUser",
    )

    private val predicateRegex = Regex("""^([a-zA-Z0-9_.]+)\s*(!=|\^=|\$=|\*=|<=|>=|=|<|>)\s*(.+)$""")

    private val lastTriggerTs = HashMap<String, Long>()
    private val launchCounts = HashMap<String, Int>()

    fun resetLaunchCounters() {
        launchCounts.clear()
    }

    fun parseSelector(raw: String): ParsedSelector? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed.length > 512) return null
        val firstBracket = trimmed.indexOf('[')
        if (firstBracket < 0) return null
        val classPrefix = if (firstBracket > 0) {
            trimmed.substring(0, firstBracket).trim().takeIf { it != "*" }
        } else {
            null
        }
        val predicates = ArrayList<SelectorPredicate>()
        var i = firstBracket
        while (i < trimmed.length) {
            while (i < trimmed.length && trimmed[i].isWhitespace()) i += 1
            if (i >= trimmed.length) break
            if (trimmed[i] != '[') return null
            i += 1
            var inSingle = false
            var inDouble = false
            var end = -1
            var j = i
            while (j < trimmed.length) {
                val ch = trimmed[j]
                val prev = if (j > i) trimmed[j - 1] else '\u0000'
                if (ch == '\'' && !inDouble && prev != '\\') inSingle = !inSingle
                else if (ch == '"' && !inSingle && prev != '\\') inDouble = !inDouble
                else if (ch == ']' && !inSingle && !inDouble) {
                    end = j
                    break
                }
                j += 1
            }
            if (inSingle || inDouble || end < 0) return null
            val body = trimmed.substring(i, end).trim()
            i = end + 1
            val match = predicateRegex.matchEntire(body) ?: return null
            val field = match.groupValues[1].trim()
            val op = match.groupValues[2]
            val rawVal = match.groupValues[3].trim()
            if (field !in allowedFields) return null
            val unquoted = if (
                (rawVal.startsWith('"') && rawVal.endsWith('"') && rawVal.length >= 2) ||
                (rawVal.startsWith('\'') && rawVal.endsWith('\'') && rawVal.length >= 2)
            ) {
                rawVal.substring(1, rawVal.length - 1)
            } else {
                rawVal
            }
            predicates.add(SelectorPredicate(field, op, unquoted))
        }
        return if (predicates.isEmpty()) null else ParsedSelector(classPrefix, predicates)
    }

    fun evaluate(
        packageName: String,
        activityId: String,
        elapsedSinceLaunchMs: Long,
        nodes: List<SplashNodeSnapshot>,
        rules: List<SplashRule>,
        policy: SplashEnginePolicy,
        nowMs: Long = System.currentTimeMillis(),
    ): SplashEvaluation {
        if (!policy.serviceEnabled) return SplashEvaluation.ServiceDisabled
        if (packageName !in policy.authorizedPackages) {
            return SplashEvaluation.ScopeNotAuthorized(packageName)
        }
        if (elapsedSinceLaunchMs > policy.splashWindowMs) {
            return SplashEvaluation.OutsideSplashWindow(elapsedSinceLaunchMs, policy.splashWindowMs)
        }

        var skippedUntested = 0
        var skippedFallback = 0
        var throttledRule: String? = null
        val candidates = ArrayList<SplashMatchResult>()

        for (rule in rules) {
            if (!rule.enabled) continue
            val isGlobal = rule.targetPackage.isBlank() || rule.targetPackage == "*" || rule.targetPackage == "全局应用"
            if (!isGlobal && rule.targetPackage != packageName) continue
            if (!matchesActivity(packageName, activityId, rule.activityIds)) continue
            val marker = rule.adScreenKeyword?.trim().orEmpty()
            if (marker.isNotEmpty() && nodes.none { it.visibleToUser && (it.text.contains(marker) || it.desc.contains(marker)) }) {
                continue
            }
            if (rule.precision == SplashPrecision.FALLBACK && !policy.allowFallbackRules) {
                skippedFallback += 1
                continue
            }
            if (policy.testedRulesOnly && !rule.tested) {
                skippedUntested += 1
                continue
            }

            val parsed = parseSelector(rule.closeSelector) ?: continue
            val matchedIndex = nodes.indexOfFirst { nodeMatches(it, parsed) }
            if (matchedIndex < 0) continue

            val lastTs = lastTriggerTs[rule.id]
            if (lastTs != null && nowMs - lastTs < rule.cooldownMs) {
                throttledRule = rule.name
                continue
            }
            val count = launchCounts[rule.id] ?: 0
            if (count >= rule.maxTriggersPerLaunch) {
                throttledRule = rule.name
                continue
            }

            val score = computeScore(rule, parsed)
            candidates.add(
                SplashMatchResult(
                    rule = rule,
                    precision = rule.precision,
                    specificityScore = score,
                    nodeIndex = matchedIndex,
                    nodeSnapshot = nodes[matchedIndex],
                    reason = buildString {
                        append(if (rule.precision == SplashPrecision.EXACT) "精确规则" else "兜底规则")
                        if (rule.activityIds.isNotEmpty()) append(" · 已限定 Activity")
                        if (marker.isNotEmpty()) append(" · 含标识「$marker」")
                    },
                ),
            )
        }

        if (candidates.isEmpty()) {
            return if (throttledRule != null) {
                SplashEvaluation.Throttled(throttledRule)
            } else {
                SplashEvaluation.NoMatch(skippedUntested, skippedFallback)
            }
        }

        candidates.sortWith(
            compareBy<SplashMatchResult> { if (it.precision == SplashPrecision.EXACT) 0 else 1 }
                .thenByDescending { it.specificityScore },
        )
        val best = candidates.first()
        return if (policy.executionMode == SplashExecutionMode.MANUAL_CONFIRM) {
            SplashEvaluation.AwaitingManualConfirm(best)
        } else {
            SplashEvaluation.AutoSkipReady(best)
        }
    }

    fun recordTriggered(ruleId: String, nowMs: Long = System.currentTimeMillis()) {
        lastTriggerTs[ruleId] = nowMs
        launchCounts[ruleId] = (launchCounts[ruleId] ?: 0) + 1
    }

    private fun matchesActivity(pkg: String, current: String, ruleActivities: List<String>): Boolean {
        if (ruleActivities.isEmpty()) return true
        val normCurrent = if (current.startsWith(".")) "$pkg$current" else current
        return ruleActivities.any { raw ->
            val normRule = if (raw.startsWith(".")) "$pkg$raw" else raw
            normRule == normCurrent
        }
    }

    private fun nodeMatches(node: SplashNodeSnapshot, selector: ParsedSelector): Boolean {
        if (!node.enabled || !node.visibleToUser) return false
        val cls = selector.className
        if (cls != null && node.className != cls && !node.className.endsWith(".$cls")) return false
        return selector.predicates.all { pred ->
            when (pred.field) {
                "id" -> compareStr(node.id, pred.operator, pred.value)
                "text" -> compareStr(node.text, pred.operator, pred.value)
                "desc" -> compareStr(node.desc, pred.operator, pred.value)
                "className" -> compareStr(node.className, pred.operator, pred.value)
                "text.length" -> compareNum(node.text.length, pred.operator, pred.value.toDoubleOrNull())
                "desc.length" -> compareNum(node.desc.length, pred.operator, pred.value.toDoubleOrNull())
                "clickable" -> compareBool(node.clickable, pred.operator, pred.value.toBooleanStrictOrNull())
                "enabled" -> compareBool(node.enabled, pred.operator, pred.value.toBooleanStrictOrNull())
                "visibleToUser" -> compareBool(node.visibleToUser, pred.operator, pred.value.toBooleanStrictOrNull())
                else -> false
            }
        }
    }

    private fun compareStr(actual: String, op: String, target: String): Boolean = when (op) {
        "=" -> actual == target
        "!=" -> actual != target
        "^=" -> actual.startsWith(target)
        "$=" -> actual.endsWith(target)
        "*=" -> actual.contains(target)
        else -> false
    }

    private fun compareNum(actual: Int, op: String, target: Double?): Boolean {
        if (target == null) return false
        val a = actual.toDouble()
        return when (op) {
            "=" -> a == target
            "!=" -> a != target
            "<" -> a < target
            "<=" -> a <= target
            ">" -> a > target
            ">=" -> a >= target
            else -> false
        }
    }

    private fun compareBool(actual: Boolean, op: String, target: Boolean?): Boolean {
        if (target == null) return false
        return when (op) {
            "=" -> actual == target
            "!=" -> actual != target
            else -> false
        }
    }

    private fun computeScore(rule: SplashRule, parsed: ParsedSelector): Int {
        var score = if (rule.precision == SplashPrecision.EXACT) 100 else 0
        if (rule.targetPackage.contains('.')) score += 50
        if (rule.activityIds.isNotEmpty()) score += 40
        if (!rule.adScreenKeyword.isNullOrBlank()) score += 20
        if (parsed.className != null) score += 10
        for (p in parsed.predicates) {
            score += when {
                p.field == "id" && p.operator == "=" -> 35
                (p.field == "text" || p.field == "desc") && p.operator == "=" -> 20
                else -> 5
            }
        }
        return score
    }
}
