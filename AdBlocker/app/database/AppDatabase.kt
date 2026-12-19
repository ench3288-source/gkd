package com.adblocker.app.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Dao
interface AdBlockLogDao {
    @Query("SELECT * FROM ad_block_logs ORDER BY timestamp DESC LIMIT :limit")
    fun observeRecent(limit: Int = 300): Flow<List<AdBlockLog>>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE action IN ('blocked', 'skipped')")
    fun observeTotalBlocked(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE action IN ('blocked', 'skipped') AND timestamp >= :startOfDayMs")
    fun observeTodayBlocked(startOfDayMs: Long): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE filterType = 'dns' AND action = 'blocked'")
    fun observeDnsBlockedCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE filterType = 'dns' AND action = 'allowed'")
    fun observeDnsAllowedCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE filterType = 'dns' AND action = 'error'")
    fun observeDnsErrorCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE filterType = 'splash' AND action = 'skipped'")
    fun observeSplashSkippedCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE filterType = 'splash' AND action = 'pending_confirm'")
    fun observeSplashPendingCount(): Flow<Int>

    @Insert
    suspend fun insert(log: AdBlockLog)

    @Query("DELETE FROM ad_block_logs")
    suspend fun clearAll()
}

@Dao
interface DnsDomainDao {
    @Query("SELECT * FROM dns_domain_entries ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<DnsDomainEntity>>

    @Query("SELECT * FROM dns_domain_entries WHERE enabled = 1")
    suspend fun getEnabledAll(): List<DnsDomainEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entry: DnsDomainEntity)

    @Query("DELETE FROM dns_domain_entries WHERE domain = :domain")
    suspend fun deleteByDomain(domain: String)
}

@Dao
interface RuleSubscriptionDao {
    @Query("SELECT * FROM rule_subscriptions ORDER BY name ASC")
    fun observeAll(): Flow<List<RuleSubscriptionEntity>>

    @Query("SELECT * FROM rule_subscriptions WHERE enabled = 1 ORDER BY name ASC")
    suspend fun getEnabledAll(): List<RuleSubscriptionEntity>

    @Query("SELECT * FROM rule_subscriptions WHERE id = :id LIMIT 1")
    suspend fun getById(id: String): RuleSubscriptionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: RuleSubscriptionEntity)

    @Query("DELETE FROM rule_subscriptions WHERE id = :id")
    suspend fun deleteById(id: String)
}

@Dao
interface SubscriptionRuleDao {
    @Query(
        """
        SELECT r.* FROM subscription_rules r
        INNER JOIN rule_subscriptions s ON s.id = r.subscriptionId
        WHERE s.enabled = 1
        """,
    )
    suspend fun getAllEnabledSubscriptionRules(): List<SubscriptionRuleEntity>

    @Insert
    suspend fun insertAll(rules: List<SubscriptionRuleEntity>)

    @Query("DELETE FROM subscription_rules WHERE subscriptionId = :subscriptionId")
    suspend fun deleteBySubscriptionId(subscriptionId: String)
}

@Dao
interface SplashRuleDao {
    @Query("SELECT * FROM splash_rules ORDER BY exact DESC, name ASC")
    fun observeAll(): Flow<List<SplashRuleEntity>>

    @Query("SELECT * FROM splash_rules WHERE enabled = 1")
    suspend fun getEnabledAll(): List<SplashRuleEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(rule: SplashRuleEntity)

    @Query("DELETE FROM splash_rules WHERE id = :id")
    suspend fun deleteById(id: String)
}

@Dao
interface AuthorizedAppDao {
    @Query("SELECT * FROM authorized_apps ORDER BY addedAt DESC")
    fun observeAll(): Flow<List<AuthorizedAppEntity>>

    @Query("SELECT * FROM authorized_apps WHERE enabled = 1")
    suspend fun getEnabledAll(): List<AuthorizedAppEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(app: AuthorizedAppEntity)

    @Query("DELETE FROM authorized_apps WHERE packageName = :packageName")
    suspend fun deleteByPackage(packageName: String)
}

@Database(
    entities = [
        AdBlockLog::class,
        DnsDomainEntity::class,
        RuleSubscriptionEntity::class,
        SubscriptionRuleEntity::class,
        SplashRuleEntity::class,
        AuthorizedAppEntity::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun adBlockLogDao(): AdBlockLogDao
    abstract fun dnsDomainDao(): DnsDomainDao
    abstract fun ruleSubscriptionDao(): RuleSubscriptionDao
    abstract fun subscriptionRuleDao(): SubscriptionRuleDao
    abstract fun splashRuleDao(): SplashRuleDao
    abstract fun authorizedAppDao(): AuthorizedAppDao

    /**
     * Atomically replaces all stored rules and metadata for a single subscription.
     * Chunked inserts prevent SQLite bind-parameter limit failures on large lists (AdGuard / OISD).
     */
    @Transaction
    open suspend fun replaceSubscriptionRulesAtomically(
        subscription: RuleSubscriptionEntity,
        blockDomains: List<String>,
        allowDomains: List<String>,
    ) {
        ruleSubscriptionDao().upsert(subscription)
        subscriptionRuleDao().deleteBySubscriptionId(subscription.id)

        val allEntities = ArrayList<SubscriptionRuleEntity>(blockDomains.size + allowDomains.size)
        for (domain in blockDomains) {
            allEntities.add(SubscriptionRuleEntity(subscriptionId = subscription.id, domain = domain, ruleType = "block"))
        }
        for (domain in allowDomains) {
            allEntities.add(SubscriptionRuleEntity(subscriptionId = subscription.id, domain = domain, ruleType = "allow"))
        }
        val chunkSize = 500
        for (start in allEntities.indices step chunkSize) {
            val end = minOf(start + chunkSize, allEntities.size)
            subscriptionRuleDao().insertAll(allEntities.subList(start, end))
        }
    }

    @Transaction
    open suspend fun deleteSubscriptionAtomically(subscriptionId: String) {
        subscriptionRuleDao().deleteBySubscriptionId(subscriptionId)
        ruleSubscriptionDao().deleteById(subscriptionId)
    }

    companion object {
        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE rule_subscriptions ADD COLUMN unsupportedCount INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE rule_subscriptions ADD COLUMN unsupportedSample TEXT")
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS subscription_rules (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        subscriptionId TEXT NOT NULL,
                        domain TEXT NOT NULL,
                        ruleType TEXT NOT NULL
                    )
                    """.trimIndent(),
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_subscription_rules_subscriptionId ON subscription_rules (subscriptionId)",
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS splash_rules (
                        id TEXT NOT NULL PRIMARY KEY,
                        name TEXT NOT NULL,
                        packageName TEXT NOT NULL,
                        activityIdsCsv TEXT NOT NULL,
                        adKeyword TEXT,
                        closeViewId TEXT,
                        closeTextPrefix TEXT,
                        exact INTEGER NOT NULL,
                        tested INTEGER NOT NULL,
                        enabled INTEGER NOT NULL,
                        cooldownMs INTEGER NOT NULL
                    )
                    """.trimIndent(),
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS authorized_apps (
                        packageName TEXT NOT NULL PRIMARY KEY,
                        label TEXT NOT NULL,
                        enabled INTEGER NOT NULL,
                        addedAt INTEGER NOT NULL
                    )
                    """.trimIndent(),
                )
            }
        }

        @Volatile
        private var instance: AppDatabase? = null

        fun getInstance(context: Context): AppDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "adblocker.db",
                )
                    .addMigrations(MIGRATION_1_2)
                    .build()
                    .also { instance = it }
            }
        }
    }
}
