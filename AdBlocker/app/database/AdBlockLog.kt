package com.adblocker.app.database

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "ad_block_logs")
data class AdBlockLog(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val target: String,
    val ruleName: String,
    val filterType: String, // "dns" | "splash"
    val action: String, // "blocked" | "allowed" | "error" | "skipped" | "pending_confirm" | "ignored"
    val detail: String = "",
    val timestamp: Long = System.currentTimeMillis(),
)

@Entity(tableName = "dns_domain_entries")
data class DnsDomainEntity(
    @PrimaryKey val domain: String,
    val listType: String, // "blacklist" | "whitelist"
    val note: String = "",
    val enabled: Boolean = true,
    val createdAt: Long = System.currentTimeMillis(),
)

@Entity(tableName = "rule_subscriptions")
data class RuleSubscriptionEntity(
    @PrimaryKey val id: String,
    val name: String,
    val url: String,
    val versionLabel: String? = null,
    val ruleCount: Int = 0,
    val unsupportedCount: Int = 0,
    val unsupportedSample: String? = null,
    val enabled: Boolean = true,
    val lastUpdatedAt: Long? = null,
    val lastError: String? = null,
)

@Entity(
    tableName = "subscription_rules",
    indices = [Index(value = ["subscriptionId"])],
)
data class SubscriptionRuleEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val subscriptionId: String,
    val domain: String,
    val ruleType: String, // "block" | "allow"
)

@Entity(tableName = "splash_rules")
data class SplashRuleEntity(
    @PrimaryKey val id: String,
    val name: String,
    val packageName: String,
    val activityIdsCsv: String = "",
    val adKeyword: String? = null,
    val closeViewId: String? = null,
    val closeTextPrefix: String? = null,
    val exact: Boolean = true,
    val tested: Boolean = false,
    val enabled: Boolean = true,
    val cooldownMs: Long = 2000L,
)

@Entity(tableName = "authorized_apps")
data class AuthorizedAppEntity(
    @PrimaryKey val packageName: String,
    val label: String = "",
    val enabled: Boolean = true,
    val addedAt: Long = System.currentTimeMillis(),
)
