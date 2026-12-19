package li.gkd.app.dns

/**
 * Official preset DNS blocklist libraries (ABP / AdGuard DNS syntax).
 */
object PresetDnsRuleLibraries {
    data class Preset(
        val id: String,
        val name: String,
        val url: String,
        val author: String,
        val description: String,
    )

    val all: List<Preset> = listOf(
        Preset(
            id = "adguard-dns-filter",
            name = "AdGuard DNS Filter",
            url = "https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt",
            author = "AdGuardTeam",
            description = "综合广告、追踪器与恶意域名过滤规则库",
        ),
        Preset(
            id = "oisd-small",
            name = "OISD Small",
            url = "https://small.oisd.nl/",
            author = "OISD",
            description = "轻量低误杀版本，适合手机端 DNS 过滤",
        ),
        Preset(
            id = "oisd-big",
            name = "OISD Big",
            url = "https://big.oisd.nl/",
            author = "OISD",
            description = "完整版规则库，覆盖广告、追踪、遥测与恶意域名",
        ),
    )
}
