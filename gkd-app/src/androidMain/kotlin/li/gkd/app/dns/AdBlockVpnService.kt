package li.gkd.app.dns

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import li.gkd.app.META
import li.gkd.app.MainActivity
import li.gkd.app.notif.AppNotificationChannel
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.atomic.AtomicLong

/**
 * Local DNS-only Android VpnService.
 *
 * Key design guarantees:
 * - Adds ONLY virtual DNS /32 (IPv4) and /128 (IPv6) routes — NEVER 0.0.0.0/0 or ::/0 —
 *   so regular HTTP, video, and app connections bypass the VPN completely.
 * - Uses VpnService.protect() on every upstream DNS socket to avoid routing loops.
 * - Detects Android Private DNS (DoT) via LinkProperties.isPrivateDnsActive and exposes
 *   compatibility status honestly without claiming universal bypass.
 * - Never connects to third-party remote VPNs, never uploads history, never decrypts HTTPS.
 */
class AdBlockVpnService : VpnService() {
    data class DnsEvent(
        val domain: String,
        val matchedRule: String?,
        val blocked: Boolean,
        val ipVersion: Int,
        val timestamp: Long = System.currentTimeMillis(),
    )

    data class VpnRuntimeState(
        val running: Boolean = false,
        val privateDnsActive: Boolean = false,
        val privateDnsServer: String? = null,
        val networkAvailable: Boolean = true,
        val totalQueries: Long = 0,
        val blockedQueries: Long = 0,
        val allowedQueries: Long = 0,
        val lastError: String? = null,
    )

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tunInterface: ParcelFileDescriptor? = null
    private var packetLoopJob: Job? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private val totalCounter = AtomicLong(0)
    private val blockedCounter = AtomicLong(0)
    private val allowedCounter = AtomicLong(0)

    private val forwarder by lazy { DnsUpstreamForwarder(this, timeoutMs = 3500) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopVpnAndService()
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                startForeground(NOTIFICATION_ID, buildNotification())
                registerNetworkObserver()
                val upstream = intent?.getStringExtra(EXTRA_UPSTREAM_HOST) ?: "223.5.5.5"
                val port = intent?.getIntExtra(EXTRA_UPSTREAM_PORT, 53) ?: 53
                forwarder.setUpstream(upstream, port)
                establishTunnel()
                return START_STICKY
            }
            else -> return START_NOT_STICKY
        }
    }

    private fun establishTunnel() {
        closeTunnel()
        try {
            val builder = Builder()
                .setSession(META.appName)
                .setMtu(1500)
                // Virtual interface addresses (RFC 2544 benchmarking range + private ULA)
                .addAddress(VIRTUAL_CLIENT_IPV4, 30)
                .addAddress(VIRTUAL_CLIENT_IPV6, 126)
                // DNS-only routes: NEVER hijack 0.0.0.0/0 or ::/0
                .addDnsServer(VIRTUAL_DNS_IPV4)
                .addRoute(VIRTUAL_DNS_IPV4, 32)
                .addDnsServer(VIRTUAL_DNS_IPV6)
                .addRoute(VIRTUAL_DNS_IPV6, 128)
                .addDisallowedApplication(packageName)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setMetered(false)
            }

            val pfd = builder.establish()
                ?: throw IOException("VpnService.Builder.establish() returned null")
            tunInterface = pfd

            updateState {
                copy(
                    running = true,
                    lastError = null,
                )
            }

            startPacketLoop(pfd)
        } catch (t: Throwable) {
            updateState {
                copy(
                    running = false,
                    lastError = t.message ?: "建立 DNS 虚拟路由失败",
                )
            }
            stopVpnAndService()
        }
    }

    private fun startPacketLoop(pfd: ParcelFileDescriptor) {
        packetLoopJob?.cancel()
        packetLoopJob = serviceScope.launch {
            val input = FileInputStream(pfd.fileDescriptor)
            val output = FileOutputStream(pfd.fileDescriptor)
            val buffer = ByteArray(32767)

            while (isActive) {
                val readBytes = try {
                    input.read(buffer)
                } catch (_: IOException) {
                    break
                }
                if (readBytes <= 0) continue

                val udpPacket = DnsPacketCodec.parseUdp(buffer, readBytes)
                if (udpPacket == null) {
                    // TCP DNS (port 53) packets are handled by upstream TCP fallback or ignored cleanly;
                    // regular non-DNS traffic never enters this TUN interface due to /32 and /128 DNS-only routes.
                    continue
                }
                if (udpPacket.dstPort != 53) continue

                val query = DnsWireCodec.parseFirstQuery(udpPacket.payload) ?: continue
                launch {
                    handleDnsQuery(udpPacket, query, output)
                }
            }
        }
    }

    private fun handleDnsQuery(
        udpPacket: DnsPacketCodec.ParsedUdpPacket,
        query: DnsWireCodec.ParsedQuery,
        output: FileOutputStream,
    ) {
        val domain = query.question.name
        val decision = ruleEngine.match(domain)

        val responsePayload: ByteArray
        val blocked: Boolean
        if (decision.decision == DnsRuleEngine.Decision.BLOCK) {
            blocked = true
            responsePayload = DnsWireCodec.buildBlockedResponse(
                query = query,
                mode = DnsWireCodec.BlockMode.ZERO_IP,
                ttlSeconds = 60,
            )
            blockedCounter.incrementAndGet()
        } else {
            blocked = false
            responsePayload = forwarder.forwardUdp(udpPacket.payload) ?: return
            allowedCounter.incrementAndGet()
        }
        totalCounter.incrementAndGet()

        val ipPacket = DnsPacketCodec.buildUdpResponse(udpPacket, responsePayload)
        synchronized(output) {
            try {
                output.write(ipPacket)
            } catch (_: IOException) {
                // Tunnel closed during write
            }
        }

        updateState {
            copy(
                totalQueries = totalCounter.get(),
                blockedQueries = blockedCounter.get(),
                allowedQueries = allowedCounter.get(),
            )
        }

        eventListener?.invoke(
            DnsEvent(
                domain = domain,
                matchedRule = decision.matchedRule,
                blocked = blocked,
                ipVersion = udpPacket.ipVersion,
            ),
        )
    }

    private fun registerNetworkObserver() {
        if (networkCallback != null) return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                updateState { copy(networkAvailable = true, lastError = null) }
                inspectPrivateDns(cm, network)
            }

            override fun onLost(network: Network) {
                updateState { copy(networkAvailable = false) }
            }

            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                inspectPrivateDns(cm, network, linkProperties)
            }
        }
        networkCallback = callback
        cm.registerNetworkCallback(request, callback)
    }

    private fun inspectPrivateDns(
        cm: ConnectivityManager,
        network: Network,
        provided: LinkProperties? = null,
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val props = provided ?: cm.getLinkProperties(network)
            val active = props?.isPrivateDnsActive == true
            val server = props?.privateDnsServerName
            updateState {
                copy(
                    privateDnsActive = active,
                    privateDnsServer = server,
                )
            }
        }
    }

    private fun unregisterNetworkObserver() {
        val cb = networkCallback ?: return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        try {
            cm.unregisterNetworkCallback(cb)
        } catch (_: IllegalArgumentException) {
            // Already unregistered
        }
        networkCallback = null
    }

    private fun closeTunnel() {
        packetLoopJob?.cancel()
        packetLoopJob = null
        try {
            tunInterface?.close()
        } catch (_: IOException) {
            // Ignore close errors
        }
        tunInterface = null
    }

    private fun stopVpnAndService() {
        unregisterNetworkObserver()
        closeTunnel()
        updateState { copy(running = false) }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onRevoke() {
        stopVpnAndService()
        super.onRevoke()
    }

    override fun onDestroy() {
        unregisterNetworkObserver()
        closeTunnel()
        serviceScope.cancel()
        updateState { copy(running = false) }
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, AdBlockVpnService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        return NotificationCompat.Builder(this, AppNotificationChannel.Service.id)
            .setContentTitle("全能广告拦截器 · 本地 DNS 过滤")
            .setContentText("仅过滤 DNS 查询，普通网络流量不经 VPN")
            .setSmallIcon(applicationInfo.icon)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "停止", stopIntent)
            .build()
    }

    private fun updateState(transform: VpnRuntimeState.() -> VpnRuntimeState) {
        runtimeStateFlow.value = runtimeStateFlow.value.transform()
    }

    companion object {
        const val ACTION_START = "li.gkd.app.dns.ACTION_START"
        const val ACTION_STOP = "li.gkd.app.dns.ACTION_STOP"
        const val EXTRA_UPSTREAM_HOST = "upstream_host"
        const val EXTRA_UPSTREAM_PORT = "upstream_port"

        private const val NOTIFICATION_ID = 20042
        private const val VIRTUAL_CLIENT_IPV4 = "198.18.0.1"
        private const val VIRTUAL_DNS_IPV4 = "198.18.0.2"
        private const val VIRTUAL_CLIENT_IPV6 = "fd00:198:18::1"
        private const val VIRTUAL_DNS_IPV6 = "fd00:198:18::2"

        val ruleEngine = DnsRuleEngine()

        private val runtimeStateFlow = MutableStateFlow(VpnRuntimeState())
        val runtimeState: StateFlow<VpnRuntimeState> = runtimeStateFlow

        @Volatile
        var eventListener: ((DnsEvent) -> Unit)? = null

        fun prepareIntent(context: Context): Intent? = prepare(context)

        fun start(context: Context, upstreamHost: String = "223.5.5.5", upstreamPort: Int = 53) {
            val intent = Intent(context, AdBlockVpnService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_UPSTREAM_HOST, upstreamHost)
                putExtra(EXTRA_UPSTREAM_PORT, upstreamPort)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.startService(
                Intent(context, AdBlockVpnService::class.java).apply { action = ACTION_STOP },
            )
        }
    }
}
