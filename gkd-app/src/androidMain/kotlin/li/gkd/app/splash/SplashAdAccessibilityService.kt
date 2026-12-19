package li.gkd.app.splash

import android.accessibilityservice.AccessibilityService
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import li.gkd.app.META
import li.gkd.app.notif.AppNotificationChannel

/**
 * Cautious, user-scoped AccessibilityService for splash ad recognition.
 *
 * Guarantees:
 * - Strictly ignores events outside `policy.authorizedPackages`.
 * - Prioritizes exact rules (`packageName + activityIds + view id`) over fallback rules.
 * - Defaults to `MANUAL_CONFIRM` mode (posts an explicit user confirm/dismiss notification
 *   before clicking the matched close button).
 * - Logs every evaluation/execution outcome in memory for audit inspection.
 * - Allows immediate stop via `ACTION_DISABLE_SERVICE` (`disableSelf()` on API 24+).
 */
class SplashAdAccessibilityService : AccessibilityService() {
    data class ExecutionAuditLog(
        val packageName: String,
        val activityId: String,
        val ruleName: String,
        val precision: SplashPrecision,
        val executionMode: SplashExecutionMode,
        val action: String, // "skipped" | "ignored" | "pending_confirm" | "no_match"
        val detail: String,
        val timestamp: Long = System.currentTimeMillis(),
    )

    private val engine = SplashRuleEngine()
    private var lastPackage: String = ""
    private var lastLaunchTs: Long = 0L
    private var pendingTargetNode: AccessibilityNodeInfo? = null
    private var pendingMatch: SplashMatchResult? = null
    private var pendingPkg: String = ""
    private var pendingActivity: String = ""

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISABLE_SERVICE -> {
                clearPending()
                policyFlow.value = policyFlow.value.copy(serviceEnabled = false)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    disableSelf()
                }
            }
            ACTION_CONFIRM_SKIP -> {
                executePendingSkip()
            }
            ACTION_DISMISS_SKIP -> {
                dismissPendingSkip()
            }
        }
        return START_NOT_STICKY
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        val policy = policyFlow.value
        if (!policy.serviceEnabled) return

        val pkg = event.packageName?.toString().orEmpty()
        if (pkg.isEmpty() || pkg == packageName) return
        if (pkg !in policy.authorizedPackages) return

        val now = System.currentTimeMillis()
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && pkg != lastPackage) {
            lastPackage = pkg
            lastLaunchTs = now
            engine.resetLaunchCounters()
        }

        val activityId = event.className?.toString().orEmpty()
        val root = rootInActiveWindow ?: return
        val flatNodes = ArrayList<AccessibilityNodeInfo>()
        val snapshots = ArrayList<SplashNodeSnapshot>()
        collectNodes(root, flatNodes, snapshots, maxNodes = 250)

        val evaluation = engine.evaluate(
            packageName = pkg,
            activityId = activityId,
            elapsedSinceLaunchMs = (now - lastLaunchTs).coerceAtLeast(0L),
            nodes = snapshots,
            rules = rulesFlow.value,
            policy = policy,
            nowMs = now,
        )

        when (evaluation) {
            is SplashEvaluation.AwaitingManualConfirm -> {
                clearPending()
                val match = evaluation.match
                val targetNode = flatNodes.getOrNull(match.nodeIndex) ?: return
                pendingTargetNode = targetNode
                pendingMatch = match
                pendingPkg = pkg
                pendingActivity = activityId
                appendLog(
                    ExecutionAuditLog(
                        packageName = pkg,
                        activityId = activityId,
                        ruleName = match.rule.name,
                        precision = match.precision,
                        executionMode = SplashExecutionMode.MANUAL_CONFIRM,
                        action = "pending_confirm",
                        detail = "已匹配关闭按钮，等待用户手动确认",
                    ),
                )
                postManualConfirmNotification(pkg, match)
            }
            is SplashEvaluation.AutoSkipReady -> {
                val match = evaluation.match
                val targetNode = flatNodes.getOrNull(match.nodeIndex) ?: return
                val clicked = targetNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                if (clicked) {
                    engine.recordTriggered(match.rule.id, now)
                }
                appendLog(
                    ExecutionAuditLog(
                        packageName = pkg,
                        activityId = activityId,
                        ruleName = match.rule.name,
                        precision = match.precision,
                        executionMode = SplashExecutionMode.AUTO_SKIP,
                        action = if (clicked) "skipped" else "ignored",
                        detail = if (clicked) "已执行跳过点击（${match.reason}）" else "节点点击失败",
                    ),
                )
            }
            else -> Unit
        }
    }

    override fun onInterrupt() {
        clearPending()
    }

    override fun onDestroy() {
        clearPending()
        super.onDestroy()
    }

    private fun executePendingSkip() {
        val node = pendingTargetNode
        val match = pendingMatch
        if (node != null && match != null) {
            val clicked = node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            if (clicked) {
                engine.recordTriggered(match.rule.id)
            }
            appendLog(
                ExecutionAuditLog(
                    packageName = pendingPkg,
                    activityId = pendingActivity,
                    ruleName = match.rule.name,
                    precision = match.precision,
                    executionMode = SplashExecutionMode.MANUAL_CONFIRM,
                    action = if (clicked) "skipped" else "ignored",
                    detail = if (clicked) "用户手动确认并已跳过" else "用户确认但节点已失效",
                ),
            )
        }
        clearPending()
    }

    private fun dismissPendingSkip() {
        val match = pendingMatch
        if (match != null) {
            appendLog(
                ExecutionAuditLog(
                    packageName = pendingPkg,
                    activityId = pendingActivity,
                    ruleName = match.rule.name,
                    precision = match.precision,
                    executionMode = SplashExecutionMode.MANUAL_CONFIRM,
                    action = "ignored",
                    detail = "用户手动忽略本次匹配",
                ),
            )
        }
        clearPending()
    }

    private fun clearPending() {
        pendingTargetNode = null
        pendingMatch = null
        pendingPkg = ""
        pendingActivity = ""
        NotificationManagerCompat.from(this).cancel(CONFIRM_NOTIF_ID)
    }

    private fun postManualConfirmNotification(pkg: String, match: SplashMatchResult) {
        val confirmIntent = PendingIntent.getService(
            this,
            101,
            Intent(this, SplashAdAccessibilityService::class.java).apply { action = ACTION_CONFIRM_SKIP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val dismissIntent = PendingIntent.getService(
            this,
            102,
            Intent(this, SplashAdAccessibilityService::class.java).apply { action = ACTION_DISMISS_SKIP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            103,
            Intent(this, SplashAdAccessibilityService::class.java).apply { action = ACTION_DISABLE_SERVICE },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(this, AppNotificationChannel.Default.id)
            .setSmallIcon(META.notificationSmallIconResId)
            .setContentTitle("检测到开屏广告（$pkg）")
            .setContentText("规则：${match.rule.name} · ${match.reason}")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .addAction(0, "确认跳过", confirmIntent)
            .addAction(0, "忽略", dismissIntent)
            .addAction(0, "关闭服务", stopIntent)
            .build()

        runCatching {
            NotificationManagerCompat.from(this).notify(CONFIRM_NOTIF_ID, notification)
        }
    }

    private fun collectNodes(
        node: AccessibilityNodeInfo?,
        outNodes: MutableList<AccessibilityNodeInfo>,
        outSnapshots: MutableList<SplashNodeSnapshot>,
        maxNodes: Int,
    ) {
        if (node == null || outNodes.size >= maxNodes) return
        outNodes.add(node)
        outSnapshots.add(
            SplashNodeSnapshot(
                id = node.viewIdResourceName.orEmpty(),
                text = node.text?.toString().orEmpty(),
                desc = node.contentDescription?.toString().orEmpty(),
                className = node.className?.toString().orEmpty(),
                clickable = node.isClickable,
                enabled = node.isEnabled,
                visibleToUser = node.isVisibleToUser,
            ),
        )
        for (i in 0 until node.childCount) {
            if (outNodes.size >= maxNodes) break
            collectNodes(node.getChild(i), outNodes, outSnapshots, maxNodes)
        }
    }

    private fun appendLog(entry: ExecutionAuditLog) {
        val current = logsFlow.value
        logsFlow.value = listOf(entry) + current.take(499)
    }

    companion object {
        const val ACTION_DISABLE_SERVICE = "li.gkd.app.splash.ACTION_DISABLE_SERVICE"
        const val ACTION_CONFIRM_SKIP = "li.gkd.app.splash.ACTION_CONFIRM_SKIP"
        const val ACTION_DISMISS_SKIP = "li.gkd.app.splash.ACTION_DISMISS_SKIP"
        private const val CONFIRM_NOTIF_ID = 44091

        private val policyFlow = MutableStateFlow(SplashEnginePolicy(serviceEnabled = false))
        private val rulesFlow = MutableStateFlow<List<SplashRule>>(emptyList())
        private val logsFlow = MutableStateFlow<List<ExecutionAuditLog>>(emptyList())

        val policyState: StateFlow<SplashEnginePolicy> = policyFlow
        val rulesState: StateFlow<List<SplashRule>> = rulesFlow
        val logsState: StateFlow<List<ExecutionAuditLog>> = logsFlow

        fun updatePolicy(policy: SplashEnginePolicy) {
            policyFlow.value = policy
        }

        fun updateRules(rules: List<SplashRule>) {
            rulesFlow.value = rules
        }
    }
}
