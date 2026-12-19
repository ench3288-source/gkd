package com.adblocker.app.accessibility

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Build
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.adblocker.app.database.AdBlockLog
import com.adblocker.app.database.AppDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Cautious, user-scoped AccessibilityService for splash ad assistance.
 * Defaults to manual confirmation mode and can be stopped immediately via ACTION_DISABLE.
 */
class AdDetectionService : AccessibilityService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val matcher = AdRuleMatcher()
    private val db by lazy { AppDatabase.getInstance(this) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISABLE) {
            serviceEnabled = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) disableSelf()
        }
        return START_NOT_STICKY
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        if (!serviceEnabled) return
        val pkg = event.packageName?.toString().orEmpty()
        if (pkg !in authorizedPackages) return

        val root = rootInActiveWindow ?: return
        val rawNodes = mutableListOf<AccessibilityNodeInfo>()
        val snapshots = mutableListOf<NodeInfo>()
        collect(root, rawNodes, snapshots, maxNodes = 200)

        val matched = matcher.match(
            packageName = pkg,
            activityId = event.className?.toString().orEmpty(),
            nodes = snapshots,
            rules = activeRules,
            authorizedPackages = authorizedPackages,
            allowFallback = allowFallbackRules,
            testedOnly = testedRulesOnly,
        ) ?: return

        val (rule, idx) = matched
        if (manualConfirmMode) {
            // In manual confirmation mode, log match and wait for explicit user confirmation
            logEvent(pkg, rule.name, "ignored", "手动确认模式：已识别广告关闭按钮，等待确认")
            return
        }

        val clicked = rawNodes.getOrNull(idx)?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true
        if (clicked) matcher.recordTriggered(rule.id)
        logEvent(
            pkg,
            rule.name,
            if (clicked) "skipped" else "ignored",
            if (clicked) "已执行跳过" else "节点点击失败",
        )
    }

    private fun logEvent(target: String, ruleName: String, action: String, detail: String) {
        scope.launch {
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
                clickable = node.isClickable,
                visible = node.isVisibleToUser,
            ),
        )
        for (i in 0 until node.childCount) {
            if (outRaw.size >= maxNodes) break
            collect(node.getChild(i), outRaw, outInfo, maxNodes)
        }
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_DISABLE = "com.adblocker.app.ACTION_DISABLE_A11Y"

        @Volatile var serviceEnabled: Boolean = false
        @Volatile var manualConfirmMode: Boolean = true
        @Volatile var allowFallbackRules: Boolean = false
        @Volatile var testedRulesOnly: Boolean = true
        @Volatile var authorizedPackages: Set<String> = emptySet()
        @Volatile var activeRules: List<AdRule> = emptyList()
    }
}
