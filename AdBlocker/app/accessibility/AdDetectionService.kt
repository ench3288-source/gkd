package com.adblocker.app.accessibility

import android.accessibilityservice.AccessibilityService
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.text.TextUtils
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.adblocker.app.MainActivity
import com.adblocker.app.database.AdBlockLog
import com.adblocker.app.database.AppDatabase
import com.adblocker.app.database.AppPreferences
import com.adblocker.app.database.SplashRuleEntity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

data class PendingConfirmInfo(
    val packageName: String,
    val activityId: String,
    val ruleId: String,
    val ruleName: String,
    val nodeText: String,
    val nodeId: String,
    val exact: Boolean,
    val timestamp: Long = System.currentTimeMillis(),
)

/**
 * Cautious, user-scoped AccessibilityService for splash ad assistance.
 *
 * Guarantees:
 * - Reads persisted authorized packages, splash rules, and preferences from Room / AppPreferences.
 * - Never claims to block all splash ads; only operates on authorized packages + matching rules.
 * - Defaults to manual confirmation mode: posts an actionable notification AND updates
 *   pendingConfirmation StateFlow so the user can explicitly Confirm or Dismiss in-app or via notification.
 * - Enforces per-rule and per-package cooldowns to avoid repeated triggering.
 * - Emergency stop reliably disables persisted state, cancels notifications, clears pending node,
 *   and calls disableSelf().
 */
class AdDetectionService : AccessibilityService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val matcher = AdRuleMatcher()
    private val db by lazy { AppDatabase.getInstance(this) }
    private val prefs by lazy { AppPreferences.getInstance(this) }

    private var pendingTargetNode: AccessibilityNodeInfo? = null
    private var pendingInfo: PendingConfirmInfo? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        connectedFlow.value = true
        scope.launch {
            reloadFromDatabase(this@AdDetectionService)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISABLE -> emergencyStopInternal()
            ACTION_CONFIRM_SKIP -> confirmPendingInternal()
            ACTION_DISMISS_SKIP -> dismissPendingInternal()
        }
        return START_NOT_STICKY
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        val settings = prefs.state.value
        if (!settings.splashEnabled) return

        val pkg = event.packageName?.toString().orEmpty()
        if (pkg.isBlank() || pkg == packageName) return
        if (pkg !in authorizedPackages) return

        val root = rootInActiveWindow ?: return
        val rawNodes = ArrayList<AccessibilityNodeInfo>()
        val snapshots = ArrayList<NodeInfo>()
        collect(root, rawNodes, snapshots, maxNodes = 220)

        val activityId = event.className?.toString().orEmpty()
        val matched = matcher.match(
            packageName = pkg,
            activityId = activityId,
            nodes = snapshots,
            rules = activeRules,
            authorizedPackages = authorizedPackages,
            allowFallback = settings.allowFallbackRules,
            testedOnly = settings.testedRulesOnly,
        ) ?: return

        val (rule, idx) = matched
        val targetNode = rawNodes.getOrNull(idx) ?: return
        val snap = snapshots.getOrNull(idx) ?: return

        if (settings.manualConfirmMode) {
            matcher.recordTriggered(rule.id, pkg)
            val info = PendingConfirmInfo(
                packageName = pkg,
                activityId = activityId,
                ruleId = rule.id,
                ruleName = rule.name,
                nodeText = snap.text.ifBlank { snap.desc },
                nodeId = snap.id,
                exact = rule.exact,
            )
            clearPendingNode()
            pendingTargetNode = targetNode
            pendingInfo = info
            pendingConfirmationFlow.value = info
            logEvent(pkg, rule.name, "pending_confirm", "手动确认模式：已识别关闭按钮，等待用户确认")
            postManualConfirmNotification(info)
            return
        }

        val clicked = runCatching { targetNode.performAction(AccessibilityNodeInfo.ACTION_CLICK) }.getOrDefault(false)
        if (clicked) {
            matcher.recordTriggered(rule.id, pkg)
        }
        logEvent(
            pkg,
            rule.name,
            if (clicked) "skipped" else "ignored",
            if (clicked) "已执行跳过（自动模式）" else "节点点击失败",
        )
    }

    private fun confirmPendingInternal() {
        val node = pendingTargetNode
        val info = pendingInfo
        if (node != null && info != null) {
            val clicked = runCatching { node.performAction(AccessibilityNodeInfo.ACTION_CLICK) }.getOrDefault(false)
            if (clicked) {
                matcher.recordTriggered(info.ruleId, info.packageName)
            }
            logEvent(
                info.packageName,
                info.ruleName,
                if (clicked) "skipped" else "ignored",
                if (clicked) "用户已确认并执行跳过" else "用户确认但目标节点已失效",
            )
        }
        clearPendingState()
    }

    private fun dismissPendingInternal() {
        val info = pendingInfo
        if (info != null) {
            logEvent(info.packageName, info.ruleName, "ignored", "用户已手动忽略本次匹配")
        }
        clearPendingState()
    }

    private fun emergencyStopInternal() {
        prefs.setSplashEnabled(false)
        matcher.clearCooldowns()
        clearPendingState()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            runCatching { disableSelf() }
        }
    }

    private fun clearPendingNode() {
        pendingTargetNode = null
    }

    private fun clearPendingState() {
        clearPendingNode()
        pendingInfo = null
        pendingConfirmationFlow.value = null
        NotificationManagerCompat.from(this).cancel(CONFIRM_NOTIF_ID)
    }

    private fun postManualConfirmNotification(info: PendingConfirmInfo) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CONFIRM_CHANNEL_ID,
                "开屏广告手动确认",
                NotificationManager.IMPORTANCE_HIGH,
            )
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }
        val openIntent = PendingIntent.getActivity(
            this,
            300,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val confirmIntent = PendingIntent.getService(
            this,
            301,
            Intent(this, AdDetectionService::class.java).apply { action = ACTION_CONFIRM_SKIP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val dismissIntent = PendingIntent.getService(
            this,
            302,
            Intent(this, AdDetectionService::class.java).apply { action = ACTION_DISMISS_SKIP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            303,
            Intent(this, AdDetectionService::class.java).apply { action = ACTION_DISABLE },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val label = info.nodeText.ifBlank { info.nodeId.ifBlank { "关闭按钮" } }
        val notif = NotificationCompat.Builder(this, CONFIRM_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_close_clear_cancel)
            .setContentTitle("检测到开屏广告关闭按钮（${info.packageName}）")
            .setContentText("规则：${info.ruleName} · 目标：$label")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .addAction(0, "确认跳过", confirmIntent)
            .addAction(0, "忽略", dismissIntent)
            .addAction(0, "紧急停止", stopIntent)
            .build()

        runCatching {
            NotificationManagerCompat.from(this).notify(CONFIRM_NOTIF_ID, notif)
        }
    }

    private fun logEvent(target: String, ruleName: String, action: String, detail: String) {
        scope.launch {
            runCatching {
                db.adBlockLogDao().insert(
                    AdBlockLog(
                        target = target,
                        ruleName = ruleName,
                        filterType = "splash",
                        action = action,
                        detail = detail,
                    ),
                )
            }
        }
    }

    private fun collect(
        node: AccessibilityNodeInfo?,
        outRaw: MutableList<AccessibilityNodeInfo>,
        outInfo: MutableList<NodeInfo>,
        maxNodes: Int,
    ) {
        if (node == null || outRaw.size >= maxNodes) return
        outRaw.add(node)
        outInfo.add(
            NodeInfo(
                id = node.viewIdResourceName.orEmpty(),
                text = node.text?.toString().orEmpty(),
                desc = node.contentDescription?.toString().orEmpty(),
                clickable = node.isClickable,
                visible = node.isVisibleToUser,
            ),
        )
        for (i in 0 until node.childCount) {
            if (outRaw.size >= maxNodes) break
            collect(node.getChild(i), outRaw, outInfo, maxNodes)
        }
    }

    override fun onInterrupt() {
        clearPendingState()
    }

    override fun onDestroy() {
        clearPendingState()
        connectedFlow.value = false
        if (instance === this) {
            instance = null
        }
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_DISABLE = "com.adblocker.app.ACTION_DISABLE_A11Y"
        const val ACTION_CONFIRM_SKIP = "com.adblocker.app.ACTION_CONFIRM_SKIP"
        const val ACTION_DISMISS_SKIP = "com.adblocker.app.ACTION_DISMISS_SKIP"

        private const val CONFIRM_CHANNEL_ID = "splash_confirm_channel"
        private const val CONFIRM_NOTIF_ID = 2001

        @Volatile private var instance: AdDetectionService? = null

        private val connectedFlow = MutableStateFlow(false)
        val isConnected: StateFlow<Boolean> = connectedFlow

        private val pendingConfirmationFlow = MutableStateFlow<PendingConfirmInfo?>(null)
        val pendingConfirmation: StateFlow<PendingConfirmInfo?> = pendingConfirmationFlow

        @Volatile var authorizedPackages: Set<String> = emptySet()
        @Volatile var activeRules: List<AdRule> = emptyList()

        suspend fun reloadFromDatabase(context: Context) {
            val db = AppDatabase.getInstance(context)
            authorizedPackages = db.authorizedAppDao().getEnabledAll().map { it.packageName }.toSet()
            activeRules = db.splashRuleDao().getEnabledAll().map { it.toDomainRule() }
        }

        fun confirmPendingFromUi() {
            instance?.confirmPendingInternal() ?: run { pendingConfirmationFlow.value = null }
        }

        fun dismissPendingFromUi() {
            instance?.dismissPendingInternal() ?: run { pendingConfirmationFlow.value = null }
        }

        fun emergencyStop(context: Context) {
            AppPreferences.getInstance(context).setSplashEnabled(false)
            instance?.emergencyStopInternal() ?: run {
                pendingConfirmationFlow.value = null
                NotificationManagerCompat.from(context).cancel(CONFIRM_NOTIF_ID)
            }
        }

        fun isAccessibilityEnabledInSettings(context: Context): Boolean {
            val expected = ComponentName(context, AdDetectionService::class.java).flattenToString()
            val enabledServices = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
            ) ?: return false
            val splitter = TextUtils.SimpleStringSplitter(':')
            splitter.setString(enabledServices)
            while (splitter.hasNext()) {
                val component = splitter.next()
                if (component.equals(expected, ignoreCase = true)) return true
            }
            return false
        }

        private fun SplashRuleEntity.toDomainRule(): AdRule = AdRule(
            id = id,
            name = name,
            packageName = packageName,
            activityIds = activityIdsCsv.split(',').map { it.trim() }.filter { it.isNotEmpty() },
            adKeyword = adKeyword?.takeIf { it.isNotBlank() },
            closeViewId = closeViewId?.takeIf { it.isNotBlank() },
            closeTextPrefix = closeTextPrefix?.takeIf { it.isNotBlank() },
            exact = exact,
            tested = tested,
            enabled = enabled,
            cooldownMs = cooldownMs,
        )
    }
}
