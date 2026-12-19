package com.adblocker.app.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat
import com.adblocker.app.MainActivity
import com.adblocker.app.database.AdBlockLog
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.rules.RuleRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException

/**
 * Local DNS-only Android VpnService.
 * Routes ONLY virtual DNS addresses (/32 and /128) — never 0.0.0.0/0 or ::/0 —
 * so regular web, video, and app traffic stays untouched.
 */
class DnsVpnService : VpnService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tun: ParcelFileDescriptor? = null
    private var loopJob: Job? = null
    private val proxy by lazy { DnsProxy(this, ruleRepository) }
    private val db by lazy { AppDatabase.getInstance(this) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopVpn()
            return START_NOT_STICKY
        }
        startForeground(NOTIF_ID, buildNotification())
        startVpn()
        return START_STICKY
    }

    private fun startVpn() {
        if (tun != null) return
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
        val pfd = builder.establish() ?: run {
            stopSelf()
            return
        }
        tun = pfd
        loopJob = scope.launch {
            val input = FileInputStream(pfd.fileDescriptor)
            val output = FileOutputStream(pfd.fileDescriptor)
            val buf = ByteArray(4096)
            while (isActive) {
                val read = try {
                    input.read(buf)
                } catch (_: IOException) {
                    break
                }
                if (read <= 0) continue
                val req = DnsPacketParser.parseUdpPacket(buf, read) ?: continue
                val outcome = proxy.handleDnsQuery(req.dnsPayload)
                val replyDns = outcome.responsePayload ?: continue
                val replyPacket = DnsPacketParser.buildUdpReplyPacket(req, replyDns)
                try {
                    output.write(replyPacket)
                } catch (_: IOException) {
                    break
                }
                if (outcome.domain.isNotEmpty()) {
                    db.adBlockLogDao().insert(
                        AdBlockLog(
                            target = outcome.domain,
                            ruleName = outcome.matchedRule ?: "放行至 ${proxy.upstreamHost}",
                            filterType = "dns",
                            action = if (outcome.blocked) "blocked" else "allowed",
                            detail = "来源：${outcome.source}",
                        ),
                    )
                }
            }
        }
    }

    private fun stopVpn() {
        loopJob?.cancel()
        loopJob = null
        runCatching { tun?.close() }
        tun = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        stopVpn()
        scope.cancel()
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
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
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
            .setContentTitle("DNS 过滤运行中")
            .setContentText("仅本地路由 DNS 请求，不上传浏览记录")
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "停止", stopIntent)
            .build()
    }

    companion object {
        const val ACTION_STOP = "com.adblocker.app.ACTION_STOP_VPN"
        private const val CHANNEL_ID = "dns_vpn_channel"
        private const val NOTIF_ID = 1001
        private const val VPN_DNS_V4 = "10.254.254.2"
        private const val VPN_DNS_V6 = "fd00:10:254::2"

        val ruleRepository = RuleRepository()
    }
}
