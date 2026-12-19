package li.gkd.app.dns

/**
 * Thread-safe O(labels) domain rule engine for local DNS filtering.
 * Enforces strict priority: Whitelist > Blacklist > Subscription rules.
 * Supports exact domains, wildcards (*.example.com), Adblock ||domain^, and hosts lines.
 */
class DnsRuleEngine {
    enum class Decision {
        ALLOW,
        BLOCK,
        PASS,
    }

    data class MatchResult(
        val decision: Decision,
        val matchedRule: String?,
        val source: String,
    )

    private data class Snapshot(
        val whitelistExact: Map<String, String>,
        val whitelistWildcard: Map<String, String>,
        val blacklistExact: Map<String, String>,
        val blacklistWildcard: Map<String, String>,
    )

    @Volatile
    private var snapshot = Snapshot(
        whitelistExact = emptyMap(),
        whitelistWildcard = emptyMap(),
        blacklistExact = emptyMap(),
        blacklistWildcard = emptyMap(),
    )

    fun updateRules(
        blacklist: Collection<String>,
        whitelist: Collection<String>,
        subscriptionRules: Collection<String>,
    ) {
        val wExact = HashMap<String, String>()
        val wWild = HashMap<String, String>()
        val bExact = HashMap<String, String>()
        val bWild = HashMap<String, String>()

        for (raw in whitelist) {
            val parsed = parseRuleLine(raw) ?: continue
            val label = "DNS 白名单: $raw"
            if (parsed.second) wWild[parsed.first] = label else wExact[parsed.first] = label
        }

        for (raw in blacklist) {
            val parsed = parseRuleLine(raw) ?: continue
            val label = "DNS 黑名单: $raw"
            if (parsed.second) bWild[parsed.first] = label else bExact[parsed.first] = label
        }

        for (raw in subscriptionRules) {
            val trimmed = raw.trim()
            if (trimmed.startsWith("@@||")) {
                val parsed = parseRuleLine(trimmed) ?: continue
                wWild.putIfAbsent(parsed.first, "订阅放行: $trimmed")
                continue
            }
            val parsed = parseRuleLine(trimmed) ?: continue
            val label = "订阅规则: $trimmed"
            if (parsed.second) bWild.putIfAbsent(parsed.first, label)
            else bExact.putIfAbsent(parsed.first, label)
        }

        snapshot = Snapshot(wExact, wWild, bExact, bWild)
    }

    fun match(domain: String): MatchResult {
        val host = domain.trim().lowercase().trimEnd('.')
        if (host.isEmpty()) return MatchResult(Decision.PASS, null, "none")

        val snap = snapshot
        lookup(host, snap.whitelistExact, snap.whitelistWildcard)?.let {
            return MatchResult(Decision.ALLOW, it, "whitelist")
        }
        lookup(host, snap.blacklistExact, snap.blacklistWildcard)?.let {
            return MatchResult(Decision.BLOCK, it, "blacklist")
        }
        return MatchResult(Decision.PASS, null, "none")
    }

    private fun lookup(
        host: String,
        exactMap: Map<String, String>,
        wildcardMap: Map<String, String>,
    ): String? {
        exactMap[host]?.let { return it }
        wildcardMap[host]?.let { return it }
        var dot = host.indexOf('.')
        while (dot != -1) {
            val suffix = host.substring(dot + 1)
            wildcardMap[suffix]?.let { return it }
            dot = host.indexOf('.', dot + 1)
        }
        return null
    }

    private fun parseRuleLine(rawLine: String): Pair<String, Boolean>? {
        var line = rawLine.trim().lowercase()
        if (line.isEmpty() || line.startsWith("#") || line.startsWith("!") || line.startsWith("[")) {
            return null
        }
        val hostsPrefix = Regex("^(?:0\\.0\\.0\\.0|127\\.0\\.0\\.1|::)\\s+([^\\s#]+)").find(line)
        if (hostsPrefix != null) {
            line = hostsPrefix.groupValues[1]
        }
        val isWildcard: Boolean
        when {
            line.startsWith("@@||") -> {
                line = line.removePrefix("@@||").substringBefore("^")
                isWildcard = true
            }
            line.startsWith("||") -> {
                line = line.removePrefix("||").substringBefore("^").substringBefore("/")
                isWildcard = true
            }
            line.startsWith("*.") -> {
                line = line.removePrefix("*.")
                isWildcard = true
            }
            else -> {
                line = line.removePrefix("https://").removePrefix("http://").substringBefore("/")
                isWildcard = false
            }
        }
        val clean = line.trim('.')
        if (clean.isEmpty() || clean.length > 253 || !clean.contains('.')) return null
        if (!clean.matches(Regex("^[a-z0-9.-]+$"))) return null
        return clean to isWildcard
    }
}
