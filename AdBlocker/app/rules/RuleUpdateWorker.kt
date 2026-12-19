package com.adblocker.app.rules

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.vpn.DnsVpnService
import java.util.concurrent.TimeUnit

/**
 * Real periodic WorkManager job that refreshes enabled rule subscriptions
 * only when the device has network connectivity. Failed updates preserve
 * the previously saved valid rule version in Room.
 */
class RuleUpdateWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val db = AppDatabase.getInstance(applicationContext)
        val enabledSubs = db.ruleSubscriptionDao().getEnabledAll()
        if (enabledSubs.isEmpty()) return Result.success()

        var anyFailed = false
        for (sub in enabledSubs) {
            val outcome = RuleSyncHelper.fetchAndSaveSubscription(
                context = applicationContext,
                repository = DnsVpnService.ruleRepository,
                id = sub.id,
                name = sub.name,
                url = sub.url,
                enabled = sub.enabled,
            )
            if (!outcome.success) {
                anyFailed = true
            }
        }
        return if (anyFailed) Result.retry() else Result.success()
    }

    companion object {
        const val UNIQUE_WORK_NAME = "adblocker_periodic_rule_update"

        fun schedule(context: Context, intervalHours: Long = 24L) {
            val safeHours = intervalHours.coerceIn(6L, 168L)
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequestBuilder<RuleUpdateWorker>(safeHours, TimeUnit.HOURS)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request,
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_WORK_NAME)
        }
    }
}
