package com.adblocker.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.DisposableEffect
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
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.adblocker.app.accessibility.AdDetectionService
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.database.AppPreferences
import com.adblocker.app.database.AuthorizedAppEntity
import com.adblocker.app.database.DnsDomainEntity
import com.adblocker.app.database.SplashRuleEntity
import com.adblocker.app.rules.RuleSyncHelper
import com.adblocker.app.rules.RuleUpdateWorker
import com.adblocker.app.ui.DnsScreen
import com.adblocker.app.ui.HomeScreen
import com.adblocker.app.ui.RulesScreen
import com.adblocker.app.ui.SettingsScreen
import com.adblocker.app.ui.SplashScreen
import com.adblocker.app.ui.StatsScreen
import com.adblocker.app.vpn.DnsVpnService
import com.adblocker.app.vpn.VpnRunState
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.UUID

private val BrandGreen = Color(0xFF15803D)
private val LightColors = lightColorScheme(primary = BrandGreen)
private val DarkColors = darkColorScheme(primary = Color(0xFF4ADE80))

class MainActivity : ComponentActivity() {
    private var uiStatusMessage by mutableStateOf<String?>(null)
    private var accessibilityGranted by mutableStateOf(false)

    private val vpnPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            uiStatusMessage = null
            startDnsVpnService()
        } else {
            AppPreferences.getInstance(this).setVpnWanted(false)
            uiStatusMessage = "VPN 授权已拒绝，DNS 过滤未开启"
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (!granted) {
            uiStatusMessage = "未授予通知权限，手动确认提示与后台状态通知可能无法显示"
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val db = AppDatabase.getInstance(this)
        val prefs = AppPreferences.getInstance(this)
        accessibilityGranted = AdDetectionService.isAccessibilityEnabledInSettings(this)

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
                var updatingSubId by remember { mutableStateOf<String?>(null) }
                val scope = rememberCoroutineScope()
                val lifecycleOwner = LocalLifecycleOwner.current

                val settings by prefs.state.collectAsState()
                val vpnStatus by DnsVpnService.statusState.collectAsState()
                val accessibilityConnected by AdDetectionService.isConnected.collectAsState()
                val pendingConfirmation by AdDetectionService.pendingConfirmation.collectAsState()

                val todayBlocked by db.adBlockLogDao().observeTodayBlocked(startOfDay).collectAsState(initial = 0)
                val totalBlocked by db.adBlockLogDao().observeTotalBlocked().collectAsState(initial = 0)
                val dnsBlocked by db.adBlockLogDao().observeDnsBlockedCount().collectAsState(initial = 0)
                val dnsAllowed by db.adBlockLogDao().observeDnsAllowedCount().collectAsState(initial = 0)
                val dnsErrors by db.adBlockLogDao().observeDnsErrorCount().collectAsState(initial = 0)
                val splashSkipped by db.adBlockLogDao().observeSplashSkippedCount().collectAsState(initial = 0)
                val splashPending by db.adBlockLogDao().observeSplashPendingCount().collectAsState(initial = 0)
                val recentLogs by db.adBlockLogDao().observeRecent(200).collectAsState(initial = emptyList())

                val domainEntries by db.dnsDomainDao().observeAll().collectAsState(initial = emptyList())
                val subscriptions by db.ruleSubscriptionDao().observeAll().collectAsState(initial = emptyList())
                val authorizedApps by db.authorizedAppDao().observeAll().collectAsState(initial = emptyList())
                val splashRules by db.splashRuleDao().observeAll().collectAsState(initial = emptyList())

                val ruleCounts by DnsVpnService.ruleRepository.activeRuleCounts.collectAsState()
                val conflicts = remember(ruleCounts) { DnsVpnService.ruleRepository.detectConflicts() }

                LaunchedEffect(Unit) {
                    RuleSyncHelper.reloadAllFromDatabase(db, DnsVpnService.ruleRepository)
                    AdDetectionService.reloadFromDatabase(this@MainActivity)
                    if (settings.autoUpdateEnabled) {
                        RuleUpdateWorker.schedule(this@MainActivity, settings.autoUpdateIntervalHours)
                    }
                    // Recover VPN state only if previously wanted AND permission is still granted.
                    if (settings.vpnWanted && vpnStatus.state == VpnRunState.STOPPED) {
                        if (VpnService.prepare(this@MainActivity) == null) {
                            startDnsVpnService()
                        } else {
                            prefs.setVpnWanted(false)
                        }
                    }
                }

                DisposableEffect(lifecycleOwner) {
                    val observer = LifecycleEventObserver { _, event ->
                        if (event == Lifecycle.Event.ON_RESUME) {
                            prefs.refresh()
                            accessibilityGranted = AdDetectionService.isAccessibilityEnabledInSettings(this@MainActivity)
                            scope.launch {
                                AdDetectionService.reloadFromDatabase(this@MainActivity)
                            }
                        }
                    }
                    lifecycleOwner.lifecycle.addObserver(observer)
                    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
                }

                val navLabels = listOf("首页", "DNS", "开屏", "规则", "统计", "设置")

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
                    Box(modifier = Modifier.padding(padding)) {
                        when (tab) {
                            0 -> HomeScreen(
                                vpnState = vpnStatus.state,
                                networkOnline = vpnStatus.networkOnline,
                                recoveryCount = vpnStatus.recoveryCount,
                                splashSettingEnabled = settings.splashEnabled,
                                accessibilityGranted = accessibilityGranted,
                                accessibilityConnected = accessibilityConnected,
                                todayBlocked = todayBlocked,
                                totalBlocked = totalBlocked,
                                activeRuleCount = ruleCounts.total,
                                statusMessage = uiStatusMessage ?: vpnStatus.lastError,
                                onToggleProtection = { enabled ->
                                    if (enabled) {
                                        ensureNotificationPermissionIfNeeded()
                                        uiStatusMessage = null
                                        requestVpnAndStart()
                                        if (accessibilityGranted) {
                                            prefs.setSplashEnabled(true)
                                        } else {
                                            uiStatusMessage = "已发起 DNS 授权；开屏辅助需先在系统无障碍中开启权限"
                                        }
                                    } else {
                                        emergencyStopAll(prefs)
                                    }
                                },
                                onEmergencyStop = { emergencyStopAll(prefs) },
                                onOpenDns = { tab = 1 },
                                onOpenSplash = { tab = 2 },
                                onOpenRules = { tab = 3 },
                            )
                            1 -> DnsScreen(
                                vpnState = vpnStatus.state,
                                upstreamHost = settings.upstreamHost,
                                fallbackUpstreamHost = settings.fallbackUpstreamHost,
                                lastError = uiStatusMessage ?: vpnStatus.lastError,
                                entries = domainEntries,
                                onToggleDns = { enabled ->
                                    if (enabled) {
                                        ensureNotificationPermissionIfNeeded()
                                        uiStatusMessage = null
                                        requestVpnAndStart()
                                    } else {
                                        stopDnsVpnService(prefs)
                                    }
                                },
                                onSaveUpstreams = { primary, fallback ->
                                    prefs.setUpstreamHosts(primary, fallback)
                                    if (vpnStatus.state == VpnRunState.RUNNING) {
                                        startService(
                                            Intent(this@MainActivity, DnsVpnService::class.java).apply {
                                                action = DnsVpnService.ACTION_RELOAD_CONFIG
                                            },
                                        )
                                    }
                                    uiStatusMessage = "已保存上游 DNS 设置"
                                },
                                onAddDomain = { domain, listType ->
                                    scope.launch {
                                        db.dnsDomainDao().upsert(DnsDomainEntity(domain = domain, listType = listType))
                                        RuleSyncHelper.reloadAllFromDatabase(db, DnsVpnService.ruleRepository)
                                    }
                                },
                                onDeleteDomain = { domain ->
                                    scope.launch {
                                        db.dnsDomainDao().deleteByDomain(domain)
                                        RuleSyncHelper.reloadAllFromDatabase(db, DnsVpnService.ruleRepository)
                                    }
                                },
                            )
                            2 -> SplashScreen(
                                splashEnabled = settings.splashEnabled,
                                accessibilityGranted = accessibilityGranted,
                                accessibilityConnected = accessibilityConnected,
                                manualConfirmMode = settings.manualConfirmMode,
                                allowFallbackRules = settings.allowFallbackRules,
                                testedRulesOnly = settings.testedRulesOnly,
                                authorizedApps = authorizedApps,
                                rules = splashRules,
                                pendingConfirmation = pendingConfirmation,
                                onToggleSplash = { enabled ->
                                    if (enabled && !accessibilityGranted) {
                                        prefs.setSplashEnabled(false)
                                        uiStatusMessage = "尚未获得系统无障碍权限，无法启用开屏辅助"
                                    } else {
                                        if (enabled) ensureNotificationPermissionIfNeeded()
                                        prefs.setSplashEnabled(enabled)
                                    }
                                },
                                onToggleManualConfirm = { prefs.setManualConfirmMode(it) },
                                onToggleAllowFallback = { prefs.setAllowFallbackRules(it) },
                                onToggleTestedOnly = { prefs.setTestedRulesOnly(it) },
                                onOpenAccessibilitySettings = {
                                    startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                },
                                onEmergencyStop = { AdDetectionService.emergencyStop(this@MainActivity) },
                                onConfirmPending = { AdDetectionService.confirmPendingFromUi() },
                                onDismissPending = { AdDetectionService.dismissPendingFromUi() },
                                onAddAuthorizedApp = { pkg, label ->
                                    scope.launch {
                                        db.authorizedAppDao().upsert(AuthorizedAppEntity(packageName = pkg, label = label))
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onToggleAuthorizedApp = { app, enabled ->
                                    scope.launch {
                                        db.authorizedAppDao().upsert(app.copy(enabled = enabled))
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onDeleteAuthorizedApp = { pkg ->
                                    scope.launch {
                                        db.authorizedAppDao().deleteByPackage(pkg)
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onAddRule = { name, pkg, txt, vid, exact, tested ->
                                    scope.launch {
                                        db.splashRuleDao().upsert(
                                            SplashRuleEntity(
                                                id = UUID.randomUUID().toString(),
                                                name = name,
                                                packageName = pkg,
                                                closeTextPrefix = txt.ifBlank { null },
                                                closeViewId = vid.ifBlank { null },
                                                exact = exact,
                                                tested = tested,
                                                enabled = true,
                                            ),
                                        )
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onToggleRuleEnabled = { rule, enabled ->
                                    scope.launch {
                                        db.splashRuleDao().upsert(rule.copy(enabled = enabled))
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onToggleRuleTested = { rule, tested ->
                                    scope.launch {
                                        db.splashRuleDao().upsert(rule.copy(tested = tested))
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                                onDeleteRule = { id ->
                                    scope.launch {
                                        db.splashRuleDao().deleteById(id)
                                        AdDetectionService.reloadFromDatabase(this@MainActivity)
                                    }
                                },
                            )
                            3 -> RulesScreen(
                                presets = DnsVpnService.ruleRepository.presetLibraries,
                                subscriptions = subscriptions,
                                ruleCounts = ruleCounts,
                                conflicts = conflicts,
                                updatingSubscriptionId = updatingSubId,
                                onAddPreset = { preset ->
                                    scope.launch {
                                        updatingSubId = preset.id
                                        RuleSyncHelper.fetchAndSaveSubscription(
                                            context = this@MainActivity,
                                            repository = DnsVpnService.ruleRepository,
                                            id = preset.id,
                                            name = preset.name,
                                            url = preset.url,
                                        )
                                        updatingSubId = null
                                    }
                                },
                                onAddCustomSubscription = { name, url ->
                                    val id = "custom_${url.hashCode().toUInt()}"
                                    scope.launch {
                                        updatingSubId = id
                                        RuleSyncHelper.fetchAndSaveSubscription(
                                            context = this@MainActivity,
                                            repository = DnsVpnService.ruleRepository,
                                            id = id,
                                            name = name,
                                            url = url,
                                        )
                                        updatingSubId = null
                                    }
                                },
                                onToggleSubscriptionEnabled = { sub, enabled ->
                                    scope.launch {
                                        RuleSyncHelper.setSubscriptionEnabled(
                                            this@MainActivity,
                                            DnsVpnService.ruleRepository,
                                            sub,
                                            enabled,
                                        )
                                    }
                                },
                                onRefreshSubscription = { sub ->
                                    scope.launch {
                                        updatingSubId = sub.id
                                        RuleSyncHelper.fetchAndSaveSubscription(
                                            context = this@MainActivity,
                                            repository = DnsVpnService.ruleRepository,
                                            id = sub.id,
                                            name = sub.name,
                                            url = sub.url,
                                            enabled = sub.enabled,
                                        )
                                        updatingSubId = null
                                    }
                                },
                                onDeleteSubscription = { id ->
                                    scope.launch {
                                        RuleSyncHelper.deleteSubscription(
                                            this@MainActivity,
                                            DnsVpnService.ruleRepository,
                                            id,
                                        )
                                    }
                                },
                            )
                            4 -> StatsScreen(
                                dnsBlocked = dnsBlocked,
                                dnsAllowed = dnsAllowed,
                                dnsErrors = dnsErrors,
                                splashSkipped = splashSkipped,
                                splashPending = splashPending,
                                logs = recentLogs,
                                onClearLogs = {
                                    scope.launch { db.adBlockLogDao().clearAll() }
                                },
                            )
                            5 -> SettingsScreen(
                                autoUpdateEnabled = settings.autoUpdateEnabled,
                                autoUpdateIntervalHours = settings.autoUpdateIntervalHours,
                                notificationDetailed = settings.notificationDetailed,
                                onToggleAutoUpdate = { enabled ->
                                    prefs.setAutoUpdate(enabled)
                                    if (enabled) {
                                        RuleUpdateWorker.schedule(this@MainActivity, settings.autoUpdateIntervalHours)
                                    } else {
                                        RuleUpdateWorker.cancel(this@MainActivity)
                                    }
                                },
                                onToggleNotificationDetailed = { detailed ->
                                    prefs.setNotificationDetailed(detailed)
                                    if (vpnStatus.state == VpnRunState.RUNNING) {
                                        startService(
                                            Intent(this@MainActivity, DnsVpnService::class.java).apply {
                                                action = DnsVpnService.ACTION_REFRESH_NOTIFICATION
                                            },
                                        )
                                    }
                                },
                                onOpenBatterySettings = {
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                                    }
                                },
                                onEmergencyStopAll = { emergencyStopAll(prefs) },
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

    private fun ensureNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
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

    private fun stopDnsVpnService(prefs: AppPreferences) {
        prefs.setVpnWanted(false)
        startService(
            Intent(this, DnsVpnService::class.java).apply {
                action = DnsVpnService.ACTION_STOP
            },
        )
    }

    private fun emergencyStopAll(prefs: AppPreferences) {
        stopDnsVpnService(prefs)
        AdDetectionService.emergencyStop(this)
        uiStatusMessage = "已紧急停止 DNS 过滤与开屏辅助服务"
    }
}
