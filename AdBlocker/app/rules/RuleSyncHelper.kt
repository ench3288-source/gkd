package com.adblocker.app.rules

import android.content.Context
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.database.RuleSubscriptionEntity
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Single coordinated path for syncing persisted Room rules into the active
 * RuleRepository snapshot across MainActivity, DnsVpnService, and RuleUpdateWorker.
 */
object RuleSyncHelper {
    private val syncMutex = Mutex()
    private val updater = RuleUpdater()

    data class SyncUpdateOutcome(
        val success: Boolean,
        val subscription: RuleSubscriptionEntity,
        val error: String? = null,
    )

    suspend fun reloadAllFromDatabase(context: Context, repository: RuleRepository): RuleCounts {
        val db = AppDatabase.getInstance(context)
        return reloadAllFromDatabase(db, repository)
    }

    suspend fun reloadAllFromDatabase(db: AppDatabase, repository: RuleRepository): RuleCounts {
        return syncMutex.withLock {
            val userEntries = db.dnsDomainDao().getEnabledAll()
            val userBlacklist = userEntries.filter { it.listType == "blacklist" }.map { it.domain }
            val userWhitelist = userEntries.filter { it.listType == "whitelist" }.map { it.domain }

            val subRules = db.subscriptionRuleDao().getAllEnabledSubscriptionRules()
            val subBlock = subRules.filter { it.ruleType == "block" }.map { it.domain }
            val subAllow = subRules.filter { it.ruleType == "allow" }.map { it.domain }

            repository.rebuildSnapshot(
                userBlacklist = userBlacklist,
                userWhitelist = userWhitelist,
                subscriptionBlock = subBlock,
                subscriptionAllow = subAllow,
                markLoadedFromStorage = true,
            )
            repository.activeRuleCounts.value
        }
    }

    suspend fun fetchAndSaveSubscription(
        context: Context,
        repository: RuleRepository,
        id: String,
        name: String,
        url: String,
        enabled: Boolean = true,
    ): SyncUpdateOutcome {
        val db = AppDatabase.getInstance(context)
        val existing = db.ruleSubscriptionDao().getById(id)

        return when (val result = updater.fetchAndParse(url)) {
            is RuleUpdater.FetchParseResult.Success -> {
                val parsed = result.parsed
                val sampleText = parsed.unsupportedSamples.takeIf { it.isNotEmpty() }?.joinToString("\n")
                val updated = RuleSubscriptionEntity(
                    id = id,
                    name = existing?.name ?: name,
                    url = url.trim(),
                    versionLabel = parsed.version ?: existing?.versionLabel ?: "未标注版本",
                    ruleCount = parsed.blockDomains.size + parsed.allowDomains.size,
                    unsupportedCount = parsed.unsupportedCount,
                    unsupportedSample = sampleText,
                    enabled = existing?.enabled ?: enabled,
                    lastUpdatedAt = System.currentTimeMillis(),
                    lastError = null,
                )
                db.replaceSubscriptionRulesAtomically(
                    subscription = updated,
                    blockDomains = parsed.blockDomains,
                    allowDomains = parsed.allowDomains,
                )
                reloadAllFromDatabase(db, repository)
                SyncUpdateOutcome(success = true, subscription = updated)
            }
            is RuleUpdater.FetchParseResult.Failure -> {
                val failed = (existing ?: RuleSubscriptionEntity(
                    id = id,
                    name = name,
                    url = url.trim(),
                    enabled = enabled,
                )).copy(lastError = result.error)
                db.ruleSubscriptionDao().upsert(failed)
                SyncUpdateOutcome(success = false, subscription = failed, error = result.error)
            }
        }
    }

    suspend fun deleteSubscription(
        context: Context,
        repository: RuleRepository,
        subscriptionId: String,
    ) {
        val db = AppDatabase.getInstance(context)
        db.deleteSubscriptionAtomically(subscriptionId)
        reloadAllFromDatabase(db, repository)
    }

    suspend fun setSubscriptionEnabled(
        context: Context,
        repository: RuleRepository,
        subscription: RuleSubscriptionEntity,
        enabled: Boolean,
    ) {
        val db = AppDatabase.getInstance(context)
        db.ruleSubscriptionDao().upsert(subscription.copy(enabled = enabled))
        reloadAllFromDatabase(db, repository)
    }
}
