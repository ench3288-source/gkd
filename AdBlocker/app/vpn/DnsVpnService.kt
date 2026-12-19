package com.adblocker.app.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.adblocker.app.MainActivity
import com.adblocker.app.database.AdBlockLog
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.database.AppPreferences
import com.adblocker.app.rules.RuleRepository
import com.adblocker.app.rules.RuleSyncHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException

enum class VpnRunState {
    STOPPED,
    STARTING,
    RUNNING,
    ERROR,
}

data class VpnServiceStatus(
    val state: VpnRunState = VpnRunState.STOPPED,
    val networkOnline: Boolean = true,
    val recoveryCount: Int = 0,
    val upstreamHost: String = "",
    val lastError: String? = null,
)

/**
 * Local DNS-only Android VpnService.
 *
 * Guarantees:
 * - Routes ONLY virtual DNS addresses (/32 and /128), NEVER 0.0.0.0/0 or ::/0,
 *   so regular web, video, and app traffic stays untouched.
 * - Handles client UDP DNS concurrently (bounded semaphore) so one slow lookup
 *   never blocks all DNS queries.
 * - Explicitly does NOT proxy client TCP DNS; replies with RFC 9293 TCP RST so
 *   clients fall back to UDP DNS cleanly.
 * - Loads persisted Room rules and AppPreferences before processing packets so
 *   START_STICKY restarts recover cleanly.
 * - Tracks network switches / recovery via ConnectivityManager.NetworkCallback.
 */
class DnsVpnService : VpnService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val querySemaphore = Semaphore(MAX_CONCURRENT_QUERIES)
    private val writeLock = Any()

    private var tun: ParcelFileDescriptor? = null
    private var loopJob: Job? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var currentTunOutput: FileOutputStream? = null

    private val proxy by lazy { DnsProxy(this, ruleRepository) }
    private val db by lazy { AppDatabase.getInstance(this) }
    private val prefs by lazy { AppPreferences.getInstance(this) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                prefs.setVpnWanted(false)
                stopVpn()
                return START_NOT_STICKY
            }
            ACTION_REFRESH_NOTIFICATION -> {
                if (statusFlow.value.state == VpnRunState.RUNNING) {
                    val nm = getSystemService(NotificationManager::class.java)
                    nm?.notify(NOTIF_ID, buildNotification(prefs.state.value.notificationDetailed))
                }
                return START_STICKY
            }
            ACTION_RELOAD_CONFIG -> {
                val settings = prefs.state.value
                proxy.updateUpstreams(settings.upstreamHost, settings.fallbackUpstreamHost)
                statusFlow.value = statusFlow.value.copy(upstreamHost = proxy.upstreamHost)
                return START_STICKY
            }
        }

        val detailed = prefs.state.value.notificationDetailed
        startForegroundSafely(buildNotification(detailed))
        startVpn()
        return START_STICKY
    }

    private fun startForegroundSafely(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun startVpn() {
        if (tun != null && statusFlow.value.state == VpnRunState.RUNNING) return
        statusFlow.value = statusFlow.value.copy(
            state = VpnRunState.STARTING,
            lastError = null,
        )

        val settings = prefs.state.value
        proxy.updateUpstreams(settings.upstreamHost, settings.fallbackUpstreamHost)

        val builder = Builder()
            .setSession("全能广告拦截器")
            .addAddress(VPN_DNS_V4, 32)
            .addRoute(VPN_DNS_V4, 32)
            .addDnsServer(VPN_DNS_V4)
            .addAddress(VPN_DNS_V6, 128)
            .addRoute(VPN_DNS_V6, 128)
            .addDnsServer(VPN_DNS_V6)
            .setMtu(1500)

        runCatching { builder.addDisallowedApplication(packageName) }

        val pfd = try {
            builder.establish()
        } catch (e: Exception) {
            prefs.setVpnWanted(false)
            statusFlow.value = VpnServiceStatus(
                state = VpnRunState.ERROR,
                lastError = "建立本地 VPN 接口失败：${e.message ?: "未知错误"}",
            )
            stopSelf()
            return
        }

        if (pfd == null) {
            prefs.setVpnWanted(false)
            statusFlow.value = VpnServiceStatus(
                state = VpnRunState.ERROR,
                lastError = "系统未授予 VPN 权限或被其他 VPN 占用",
            )
            stopSelf()
            return
        }

        tun = pfd
        val output = FileOutputStream(pfd.fileDescriptor)
        currentTunOutput = output
        prefs.setVpnWanted(true)
        registerNetworkCallback()

        statusFlow.value = VpnServiceStatus(
            state = VpnRunState.RUNNING,
            networkOnline = isCurrentlyOnline(),
            recoveryCount = statusFlow.value.recoveryCount,
            upstreamHost = proxy.upstreamHost,
            lastError = null,
        )
        getSystemService(NotificationManager::class.java)
            ?.notify(NOTIF_ID, buildNotification(prefs.state.value.notificationDetailed))

        loopJob = scope.launch {
            // Ensure persisted Room rules are loaded before evaluating DNS packets (important on sticky restart).
            if (!ruleRepository.loadedFromStorage.value) {
                runCatching { RuleSyncHelper.reloadAllFromDatabase(db, ruleRepository) }
            }

            val input = FileInputStream(pfd.fileDescriptor)
            val buf = ByteArray(4096)
            while (isActive) {
                val read = try {
                    input.read(buf)
                } catch (_: IOException) {
                    break
                }
                if (read <= 0) continue

                val udpPacket = DnsPacketParser.parseUdpPacket(buf, read)
                if (udpPacket != null) {
                    val snapshot = udpPacket
                    launch {
                        querySemaphore.withPermit {
                            handleUdpDnsPacket(snapshot, output)
                        }
                    }
                    continue
                }

                // Client TCP:53 is not proxied; send clean RFC 9293 RST so clients fall back to UDP immediately.
                val tcpPacket = DnsPacketParser.parseTcpDnsPacket(buf, read)
                if (tcpPacket != null) {
                    val rst = DnsPacketParser.buildTcpRstReply(tcpPacket)
                    writeToTun(output, rst)
                }
            }
        }
    }

    private suspend fun handleUdpDnsPacket(request: DnsPacketParser.UdpDnsPacket, output: FileOutputStream) {
        val outcome = proxy.handleDnsQuery(request.dnsPayload)
        val replyDns = outcome.responsePayload
        if (replyDns != null) {
            val replyPacket = DnsPacketParser.buildUdpReplyPacket(request, replyDns)
            writeToTun(output, replyPacket)
        }
        if (outcome.domain.isNotEmpty()) {
            val ruleLabel = when {
                outcome.matchedRule != null -> outcome.matchedRule
                outcome.action == "error" -> "上游 DNS 失败"
                else -> "放行至上游"
            }
            runCatching {
                db.adBlockLogDao().insert(
                    AdBlockLog(
                        target = outcome.domain,
                        ruleName = ruleLabel,
                        filterType = "dns",
                        action = outcome.action,
                        detail = "${outcome.detail}（来源：${outcome.source}）",
                    ),
                )
            }
        }
    }

    private fun writeToTun(output: FileOutputStream, bytes: ByteArray) {
        synchronized(writeLock) {
            try {
                if (currentTunOutput === output) {
                    output.write(bytes)
                }
            } catch (_: IOException) {
                // TUN closed during shutdown; loop handles teardown.
            }
        }
    }

    private fun registerNetworkCallback() {
        if (networkCallback != null) return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                    runCatching { setUnderlyingNetworks(arrayOf(network)) }
                }
                val prev = statusFlow.value
                val recovered = !prev.networkOnline
                statusFlow.value = prev.copy(
                    networkOnline = true,
                    recoveryCount = if (recovered) prev.recoveryCount + 1 else prev.recoveryCount,
                    lastError = null,
                )
                if (statusFlow.value.state == VpnRunState.RUNNING) {
                    getSystemService(NotificationManager::class.java)
                        ?.notify(NOTIF_ID, buildNotification(prefs.state.value.notificationDetailed))
                }
            }

            override fun onLost(network: Network) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                    runCatching { setUnderlyingNetworks(null) }
                }
                statusFlow.value = statusFlow.value.copy(
                    networkOnline = false,
                    lastError = "网络已断开，等待恢复后自动续接",
                )
                if (statusFlow.value.state == VpnRunState.RUNNING) {
                    getSystemService(NotificationManager::class.java)
                        ?.notify(NOTIF_ID, buildNotification(prefs.state.value.notificationDetailed))
                }
            }
        }
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        runCatching { cm.registerNetworkCallback(request, callback) }
            .onSuccess { networkCallback = callback }
    }

    private fun unregisterNetworkCallback() {
        val cb = networkCallback ?: return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        runCatching { cm.unregisterNetworkCallback(cb) }
        networkCallback = null
    }

    private fun isCurrentlyOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val active = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override fun onRevoke() {
        prefs.setVpnWanted(false)
        statusFlow.value = VpnServiceStatus(
            state = VpnRunState.STOPPED,
            lastError = "VPN 授权已在系统设置中被撤销或被其他 VPN 接管",
        )
        stopVpn(clearError = false)
    }

    private fun stopVpn(clearError: Boolean = true) {
        loopJob?.cancel()
        loopJob = null
        unregisterNetworkCallback()
        synchronized(writeLock) {
            currentTunOutput = null
        }
        runCatching { tun?.close() }
        tun = null
        statusFlow.value = statusFlow.value.copy(
            state = VpnRunState.STOPPED,
            lastError = if (clearError) null else statusFlow.value.lastError,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        stopVpn(clearError = false)
        scope.cancel()
        super.onDestroy()
    }

    private fun buildNotification(detailed: Boolean): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "DNS 过滤服务",
                NotificationManager.IMPORTANCE_LOW,
            )
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }
        val openIntent = PendingIntent.getActivity(
            this,
            1,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, DnsVpnService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val status = statusFlow.value
        val contentText = if (detailed) {
            val rules = ruleRepository.activeRuleCount.value
            val net = if (status.networkOnline) "网络正常" else "网络断开"
            "仅路由 UDP DNS · 上游 ${proxy.upstreamHost} · 生效规则 $rules 条 · $net"
        } else {
            "本地 DNS 过滤服务运行中（精简通知）"
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
            .setContentTitle(if (detailed) "全能广告拦截器运行中" else "DNS 过滤运行中")
            .setContentText(contentText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, "停止", stopIntent)
            .build()
    }

    companion object {
        const val ACTION_STOP = "com.adblocker.app.ACTION_STOP_VPN"
        const val ACTION_REFRESH_NOTIFICATION = "com.adblocker.app.ACTION_REFRESH_NOTIFICATION"
        const val ACTION_RELOAD_CONFIG = "com.adblocker.app.ACTION_RELOAD_CONFIG"
        const val VPN_DNS_V4 = "10.254.254.2"
        const val VPN_DNS_V6 = "fd00:10:254::2"

        private const val CHANNEL_ID = "dns_vpn_channel"
        private const val NOTIF_ID = 1001
        private const val MAX_CONCURRENT_QUERIES = 32

        private val statusFlow = MutableStateFlow(VpnServiceStatus())
        val statusState: StateFlow<VpnServiceStatus> = statusFlow

        val ruleRepository = RuleRepository()
    }
}
