package com.adblocker.app.database

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "ad_block_logs")
data class AdBlockLog(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val target: String,
    val ruleName: String,
    val filterType: String, // "dns" | "splash"
    val action: String, // "blocked" | "allowed" | "skipped" | "ignored"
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
    val enabled: Boolean = true,
    val lastUpdatedAt: Long? = null,
    val lastError: String? = null,
)
