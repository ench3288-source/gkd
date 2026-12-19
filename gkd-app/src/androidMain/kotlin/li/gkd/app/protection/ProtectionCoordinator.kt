package li.gkd.app.protection

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import li.gkd.app.META
import li.gkd.app.MainActivity
import li.gkd.app.dns.AdBlockVpnService
import li.gkd.app.notif.AppNotificationChannel
import li.gkd.app.splash.SplashAdAccessibilityService

/**
 * Unified Android coordinator linking:
 * - Local DNS-only VpnService (AdBlockVpnService)
 * - Scoped Splash AccessibilityService (SplashAdAccessibilityService)
 * - Ongoing status-bar notification with stop action
 * - Connectivity recovery listener and battery optimization check helper
 */
class ProtectionCoordinator(private val context: Context) {
    data class HealthSnapshot(
        val dnsRunning: Boolean = false,
        val splashEnabled: Boolean = false,
        val networkOnline: Boolean = true,
        val batteryOptimized: Boolean = true,
        val recoveryCount: Int = 0,
        val todayBlocked: Long = 0,
        val activeRuleCount: Int = 0,
        val lastAlert: String? = null,
    )

    private val snapshotFlow = MutableStateFlow(HealthSnapshot())
    val healthState: StateFlow<HealthSnapshot> = snapshotFlow

    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    fun startAll(activeRuleCount: Int) {
        val current = snapshotFlow.value
        snapshotFlow.value = current.copy(
            dnsRunning = true,
            splashEnabled = true,
            activeRuleCount = activeRuleCount,
            batteryOptimized = isBatteryOptimizationActive(),
            lastAlert = null,
        )
        updateStatusNotification()
    }

    fun stopAll() {
        context.startService(
            Intent(context, AdBlockVpnService::class.java).apply {
                action = AdBlockVpnService.ACTION_STOP
            },
        )
        context.startService(
            Intent(context, SplashAdAccessibilityService::class.java).apply {
                action = SplashAdAccessibilityService.ACTION_DISABLE_SERVICE
            },
        )
        snapshotFlow.value = snapshotFlow.value.copy(
            dnsRunning = false,
            splashEnabled = false,
        )
        NotificationManagerCompat.from(context).cancel(STATUS_NOTIF_ID)
    }

    fun registerNetworkRecovery(onRecovered: () -> Unit) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        if (networkCallback != null) return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val prev = snapshotFlow.value
                val recovered = !prev.networkOnline
                snapshotFlow.value = prev.copy(
                    networkOnline = true,
                    recoveryCount = if (recovered) prev.recoveryCount + 1 else prev.recoveryCount,
                    lastAlert = null,
                )
                if (recovered) onRecovered()
                updateStatusNotification()
            }

            override fun onLost(network: Network) {
                snapshotFlow.value = snapshotFlow.value.copy(
                    networkOnline = false,
                    lastAlert = "网络已断开，等待恢复后自动续接",
                )
                updateStatusNotification()
            }
        }
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        runCatching { cm.registerNetworkCallback(request, callback) }
            .onSuccess { networkCallback = callback }
    }

    fun unregisterNetworkRecovery() {
        val cb = networkCallback ?: return
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        runCatching { cm.unregisterNetworkCallback(cb) }
        networkCallback = null
    }

    fun isBatteryOptimizationActive(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return !pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun buildBatteryOptimizationSettingsIntent(): Intent {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        }
    }

    fun updateMetrics(todayBlocked: Long, activeRuleCount: Int, lastAlert: String? = null) {
        snapshotFlow.value = snapshotFlow.value.copy(
            todayBlocked = todayBlocked,
            activeRuleCount = activeRuleCount,
            batteryOptimized = isBatteryOptimizationActive(),
            lastAlert = lastAlert,
        )
        updateStatusNotification()
    }

    fun updateStatusNotification() {
        val snap = snapshotFlow.value
        if (!snap.dnsRunning && !snap.splashEnabled) {
            NotificationManagerCompat.from(context).cancel(STATUS_NOTIF_ID)
            return
        }
        val openIntent = PendingIntent.getActivity(
            context,
            201,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            context,
            202,
            Intent(context, AdBlockVpnService::class.java).apply { action = AdBlockVpnService.ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val statusText = buildString {
            append("规则 ${snap.activeRuleCount} 条 · 今日拦截 ${snap.todayBlocked} 次")
            if (!snap.networkOnline) append(" · 离线等待恢复")
            else if (snap.lastAlert != null) append(" · ${snap.lastAlert}")
        }
        val notif = NotificationCompat.Builder(context, AppNotificationChannel.Default.id)
            .setSmallIcon(META.notificationSmallIconResId)
            .setContentTitle("全能广告拦截器运行中")
            .setContentText(statusText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, "停止服务", stopIntent)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(STATUS_NOTIF_ID, notif)
        }
    }

    companion object {
        private const val STATUS_NOTIF_ID = 44099
    }
}
