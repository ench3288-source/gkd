package com.adblocker.app.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Dao
interface AdBlockLogDao {
    @Query("SELECT * FROM ad_block_logs ORDER BY timestamp DESC LIMIT :limit")
    fun observeRecent(limit: Int = 300): Flow<List<AdBlockLog>>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE action IN ('blocked', 'skipped')")
    fun observeTotalBlocked(): Flow<Int>

    @Query("SELECT COUNT(*) FROM ad_block_logs WHERE action IN ('blocked', 'skipped') AND timestamp >= :startOfDayMs")
    fun observeTodayBlocked(startOfDayMs: Long): Flow<Int>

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

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: RuleSubscriptionEntity)

    @Query("DELETE FROM rule_subscriptions WHERE id = :id")
    suspend fun deleteById(id: String)
}

@Database(
    entities = [AdBlockLog::class, DnsDomainEntity::class, RuleSubscriptionEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun adBlockLogDao(): AdBlockLogDao
    abstract fun dnsDomainDao(): DnsDomainDao
    abstract fun ruleSubscriptionDao(): RuleSubscriptionDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        fun getInstance(context: Context): AppDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "adblocker.db",
                ).build().also { instance = it }
            }
        }
    }
}
