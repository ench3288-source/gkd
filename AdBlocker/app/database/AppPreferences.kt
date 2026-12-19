package com.adblocker.app.database

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Persistent app preferences shared cleanly across Activity, DnsVpnService,
 * AdDetectionService, and RuleUpdateWorker.
 */
data class AppSettingsState(
    val upstreamHost: String = DEFAULT_UPSTREAM_HOST,
    val fallbackUpstreamHost: String = DEFAULT_FALLBACK_UPSTREAM_HOST,
    val autoUpdateEnabled: Boolean = false,
    val autoUpdateIntervalHours: Long = 24L,
    val notificationDetailed: Boolean = true,
    val splashEnabled: Boolean = false,
    val manualConfirmMode: Boolean = true,
    val allowFallbackRules: Boolean = false,
    val testedRulesOnly: Boolean = true,
    val vpnWanted: Boolean = false,
) {
    companion object {
        const val DEFAULT_UPSTREAM_HOST = "223.5.5.5"
        const val DEFAULT_FALLBACK_UPSTREAM_HOST = "119.29.29.29"
    }
}

class AppPreferences private constructor(context: Context) {
    private val prefs: SharedPreferences = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val stateFlow = MutableStateFlow(readState())
    val state: StateFlow<AppSettingsState> = stateFlow

    private fun readState(): AppSettingsState = AppSettingsState(
        upstreamHost = prefs.getString(KEY_UPSTREAM_HOST, AppSettingsState.DEFAULT_UPSTREAM_HOST)
            .orEmpty()
            .ifBlank { AppSettingsState.DEFAULT_UPSTREAM_HOST },
        fallbackUpstreamHost = prefs.getString(KEY_FALLBACK_UPSTREAM_HOST, AppSettingsState.DEFAULT_FALLBACK_UPSTREAM_HOST)
            .orEmpty()
            .ifBlank { AppSettingsState.DEFAULT_FALLBACK_UPSTREAM_HOST },
        autoUpdateEnabled = prefs.getBoolean(KEY_AUTO_UPDATE, false),
        autoUpdateIntervalHours = prefs.getLong(KEY_AUTO_UPDATE_HOURS, 24L).coerceIn(6L, 168L),
        notificationDetailed = prefs.getBoolean(KEY_NOTIFICATION_DETAILED, true),
        splashEnabled = prefs.getBoolean(KEY_SPLASH_ENABLED, false),
        manualConfirmMode = prefs.getBoolean(KEY_MANUAL_CONFIRM, true),
        allowFallbackRules = prefs.getBoolean(KEY_ALLOW_FALLBACK, false),
        testedRulesOnly = prefs.getBoolean(KEY_TESTED_ONLY, true),
        vpnWanted = prefs.getBoolean(KEY_VPN_WANTED, false),
    )

    fun setUpstreamHosts(primary: String, fallback: String) {
        val cleanPrimary = primary.trim()
        val cleanFallback = fallback.trim()
        prefs.edit()
            .putString(KEY_UPSTREAM_HOST, cleanPrimary)
            .putString(KEY_FALLBACK_UPSTREAM_HOST, cleanFallback)
            .apply()
        refresh()
    }

    fun setAutoUpdate(enabled: Boolean, intervalHours: Long = stateFlow.value.autoUpdateIntervalHours) {
        prefs.edit()
            .putBoolean(KEY_AUTO_UPDATE, enabled)
            .putLong(KEY_AUTO_UPDATE_HOURS, intervalHours.coerceIn(6L, 168L))
            .apply()
        refresh()
    }

    fun setNotificationDetailed(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_NOTIFICATION_DETAILED, enabled).apply()
        refresh()
    }

    fun setSplashEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_SPLASH_ENABLED, enabled).apply()
        refresh()
    }

    fun setManualConfirmMode(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_MANUAL_CONFIRM, enabled).apply()
        refresh()
    }

    fun setAllowFallbackRules(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_ALLOW_FALLBACK, enabled).apply()
        refresh()
    }

    fun setTestedRulesOnly(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_TESTED_ONLY, enabled).apply()
        refresh()
    }

    fun setVpnWanted(wanted: Boolean) {
        prefs.edit().putBoolean(KEY_VPN_WANTED, wanted).apply()
        refresh()
    }

    fun refresh() {
        stateFlow.value = readState()
    }

    companion object {
        private const val PREFS_NAME = "adblocker_settings"
        private const val KEY_UPSTREAM_HOST = "upstream_host"
        private const val KEY_FALLBACK_UPSTREAM_HOST = "fallback_upstream_host"
        private const val KEY_AUTO_UPDATE = "auto_update_enabled"
        private const val KEY_AUTO_UPDATE_HOURS = "auto_update_hours"
        private const val KEY_NOTIFICATION_DETAILED = "notification_detailed"
        private const val KEY_SPLASH_ENABLED = "splash_enabled"
        private const val KEY_MANUAL_CONFIRM = "manual_confirm_mode"
        private const val KEY_ALLOW_FALLBACK = "allow_fallback_rules"
        private const val KEY_TESTED_ONLY = "tested_rules_only"
        private const val KEY_VPN_WANTED = "vpn_wanted"

        @Volatile
        private var instance: AppPreferences? = null

        fun getInstance(context: Context): AppPreferences {
            return instance ?: synchronized(this) {
                instance ?: AppPreferences(context).also { instance = it }
            }
        }
    }
}
