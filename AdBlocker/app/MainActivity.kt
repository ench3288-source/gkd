package com.adblocker.app

import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.adblocker.app.accessibility.AdDetectionService
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.database.DnsDomainEntity
import com.adblocker.app.database.RuleSubscriptionEntity
import com.adblocker.app.rules.RuleUpdater
import com.adblocker.app.ui.DnsScreen
import com.adblocker.app.ui.HomeScreen
import com.adblocker.app.ui.RulesScreen
import com.adblocker.app.ui.SettingsScreen
import com.adblocker.app.ui.SplashScreen
import com.adblocker.app.vpn.DnsVpnService
import kotlinx.coroutines.launch
import java.util.Calendar

private val BrandGreen = Color(0xFF15803D)
private val LightColors = lightColorScheme(primary = BrandGreen)
private val DarkColors = darkColorScheme(primary = Color(0xFF4ADE80))

class MainActivity : ComponentActivity() {
    private val vpnPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            startDnsVpnService()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val db = AppDatabase.getInstance(this)
        val updater = RuleUpdater(DnsVpnService.ruleRepository)

        val startOfDay = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis

        setContent {
            val isDark = false
            MaterialTheme(colorScheme = if (isDark) DarkColors else LightColors) {
                var tab by remember { mutableIntStateOf(0) }
                var protectionEnabled by remember { mutableStateOf(false) }
                var dnsEnabled by remember { mutableStateOf(false) }
                var splashEnabled by remember { mutableStateOf(false) }
                var manualConfirm by remember { mutableStateOf(true) }
                var autoUpdate by remember { mutableStateOf(false) }
                var notifyBar by remember { mutableStateOf(true) }
                val scope = rememberCoroutineScope()

                LaunchedEffect(Unit) {
                    syncUserLists(db)
                }

                val todayBlocked by db.adBlockLogDao().observeTodayBlocked(startOfDay).collectAsState(initial = 0)
                val totalBlocked by db.adBlockLogDao().observeTotalBlocked().collectAsState(initial = 0)
                val domainEntries by db.dnsDomainDao().observeAll().collectAsState(initial = emptyList())
                val subscriptions by db.ruleSubscriptionDao().observeAll().collectAsState(initial = emptyList())
                val ruleCount by DnsVpnService.ruleRepository.activeRuleCount.collectAsState(initial = 0)

                val navLabels = listOf("首页", "DNS", "开屏", "规则", "设置")

                Scaffold(
                    bottomBar = {
                        NavigationBar {
                            navLabels.forEachIndexed { index, label ->
                                NavigationBarItem(
                                    selected = tab == index,
                                    onClick = { tab = index },
                                    icon = { Text(label.take(1)) },
                                    label = { Text(label) },
                                )
                            }
                        }
                    },
                ) { padding ->
                    val modifier = Modifier.padding(padding)
                    androidx.compose.foundation.layout.Box(modifier = modifier) {
                        when (tab) {
                            0 -> HomeScreen(
                                protectionEnabled = protectionEnabled,
                                dnsRunning = dnsEnabled,
                                splashEnabled = splashEnabled,
                                todayBlocked = todayBlocked,
                                totalBlocked = totalBlocked,
                                activeRuleCount = ruleCount,
                                onToggleProtection = { enabled ->
                                    protectionEnabled = enabled
                                    dnsEnabled = enabled
                                    splashEnabled = enabled
                                    AdDetectionService.serviceEnabled = enabled
                                    if (enabled) requestVpnAndStart() else stopDnsVpnService()
                                },
                                onOpenDns = { tab = 1 },
                                onOpenSplash = { tab = 2 },
                                onOpenRules = { tab = 3 },
                            )
                            1 -> DnsScreen(
                                dnsEnabled = dnsEnabled,
                                upstreamHost = "223.5.5.5",
                                entries = domainEntries,
                                onToggleDns = { enabled ->
                                    dnsEnabled = enabled
                                    if (enabled) requestVpnAndStart() else stopDnsVpnService()
                                },
                                onAddDomain = { domain, listType ->
                                    scope.launch {
                                        db.dnsDomainDao().upsert(DnsDomainEntity(domain = domain, listType = listType))
                                        syncUserLists(db)
                                    }
                                },
                                onDeleteDomain = { domain ->
                                    scope.launch {
                                        db.dnsDomainDao().deleteByDomain(domain)
                                        syncUserLists(db)
                                    }
                                },
                            )
                            2 -> SplashScreen(
                                splashEnabled = splashEnabled,
                                manualConfirmMode = manualConfirm,
                                authorizedPackageCount = AdDetectionService.authorizedPackages.size,
                                exactRuleCount = AdDetectionService.activeRules.count { it.exact },
                                onToggleSplash = { enabled ->
                                    splashEnabled = enabled
                                    AdDetectionService.serviceEnabled = enabled
                                },
                                onToggleManualConfirm = { enabled ->
                                    manualConfirm = enabled
                                    AdDetectionService.manualConfirmMode = enabled
                                },
                                onOpenAccessibilitySettings = {
                                    startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                },
                                onEmergencyStop = {
                                    splashEnabled = false
                                    AdDetectionService.serviceEnabled = false
                                    startService(
                                        Intent(this@MainActivity, AdDetectionService::class.java).apply {
                                            action = AdDetectionService.ACTION_DISABLE
                                        },
                                    )
                                },
                            )
                            3 -> RulesScreen(
                                presets = DnsVpnService.ruleRepository.presetLibraries,
                                subscriptions = subscriptions,
                                onAddPreset = { preset ->
                                    scope.launch {
                                        val res = updater.updateFromUrl(preset.url)
                                        db.ruleSubscriptionDao().upsert(
                                            RuleSubscriptionEntity(
                                                id = preset.id,
                                                name = preset.name,
                                                url = preset.url,
                                                versionLabel = res.version,
                                                ruleCount = res.ruleCount,
                                                lastUpdatedAt = if (res.success) System.currentTimeMillis() else null,
                                                lastError = res.error,
                                            ),
                                        )
                                    }
                                },
                                onRefreshSubscription = { sub ->
                                    scope.launch {
                                        val res = updater.updateFromUrl(sub.url)
                                        db.ruleSubscriptionDao().upsert(
                                            sub.copy(
                                                versionLabel = if (res.success) res.version else sub.versionLabel,
                                                ruleCount = if (res.success) res.ruleCount else sub.ruleCount,
                                                lastUpdatedAt = if (res.success) System.currentTimeMillis() else sub.lastUpdatedAt,
                                                lastError = res.error,
                                            ),
                                        )
                                    }
                                },
                                onDeleteSubscription = { id ->
                                    scope.launch { db.ruleSubscriptionDao().deleteById(id) }
                                },
                            )
                            4 -> SettingsScreen(
                                autoUpdateEnabled = autoUpdate,
                                notificationEnabled = notifyBar,
                                onToggleAutoUpdate = { autoUpdate = it },
                                onToggleNotification = { notifyBar = it },
                                onOpenBatterySettings = {
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                                    }
                                },
                                onClearLogs = {
                                    scope.launch { db.adBlockLogDao().clearAll() }
                                },
                            )
                        }
                    }
                }
            }
        }
    }

    private fun requestVpnAndStart() {
        val prepareIntent = VpnService.prepare(this)
        if (prepareIntent != null) {
            vpnPermissionLauncher.launch(prepareIntent)
        } else {
            startDnsVpnService()
        }
    }

    private fun startDnsVpnService() {
        val intent = Intent(this, DnsVpnService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
    }

    private fun stopDnsVpnService() {
        startService(
            Intent(this, DnsVpnService::class.java).apply {
                action = DnsVpnService.ACTION_STOP
            },
        )
    }

    private suspend fun syncUserLists(db: AppDatabase) {
        val entries = db.dnsDomainDao().getEnabledAll()
        val blacklist = entries.filter { it.listType == "blacklist" }.map { it.domain }
        val whitelist = entries.filter { it.listType == "whitelist" }.map { it.domain }
        DnsVpnService.ruleRepository.replaceUserLists(blacklist = blacklist, whitelist = whitelist)
    }
}
