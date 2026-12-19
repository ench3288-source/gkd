package com.adblocker.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.adblocker.app.vpn.VpnRunState

@Composable
fun HomeScreen(
    vpnState: VpnRunState,
    networkOnline: Boolean,
    recoveryCount: Int,
    splashSettingEnabled: Boolean,
    accessibilityGranted: Boolean,
    accessibilityConnected: Boolean,
    todayBlocked: Int,
    totalBlocked: Int,
    activeRuleCount: Int,
    statusMessage: String?,
    onToggleProtection: (Boolean) -> Unit,
    onEmergencyStop: () -> Unit,
    onOpenDns: () -> Unit,
    onOpenSplash: () -> Unit,
    onOpenRules: () -> Unit,
) {
    val dnsRunning = vpnState == VpnRunState.RUNNING
    val splashActive = splashSettingEnabled && accessibilityGranted
    val protectionActive = dnsRunning || splashActive

    val protectionLabel = when {
        vpnState == VpnRunState.STARTING -> "正在启动 DNS 过滤…"
        dnsRunning && splashActive -> "DNS 过滤与开屏辅助已开启"
        dnsRunning -> "DNS 过滤已开启（开屏辅助未就绪）"
        splashActive -> "开屏辅助已开启（DNS 未开启）"
        else -> "保护未启用"
    }

    val dnsSummary = when (vpnState) {
        VpnRunState.RUNNING -> {
            val net = if (networkOnline) "网络正常" else "网络断开，等待恢复"
            "本地 UDP DNS 过滤运行中 · $net" + if (recoveryCount > 0) "（已恢复 $recoveryCount 次）" else ""
        }
        VpnRunState.STARTING -> "正在请求或建立本地 VPN 接口…"
        VpnRunState.ERROR -> "启动异常，请点击查看原因"
        VpnRunState.STOPPED -> "未运行（点击配置与授权）"
    }

    val splashSummary = when {
        !accessibilityGranted -> "未获得无障碍权限（点击前往系统授权）"
        !splashSettingEnabled -> "已授权，但当前开关已关闭"
        accessibilityConnected -> "已启用并已连接（仅授权应用与已启用规则）"
        else -> "已授权但系统服务未连接"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = protectionLabel,
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        text = "无需 Root · 整合 DNS 过滤、开屏辅助与规则管理",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(
                    checked = protectionActive,
                    onCheckedChange = onToggleProtection,
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(onClick = { onToggleProtection(!protectionActive) }) {
                    Text(if (protectionActive) "一键关闭全部" else "一键开启保护")
                }
                OutlinedButton(onClick = onEmergencyStop) {
                    Text("紧急停止")
                }
                OutlinedButton(onClick = onOpenRules) {
                    Text("规则中心")
                }
            }
        }

        if (!statusMessage.isNullOrBlank()) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
            ) {
                Text(
                    text = statusMessage,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onErrorContainer,
                    modifier = Modifier.padding(12.dp),
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            StatCard(title = "今日拦截", value = todayBlocked.toString(), modifier = Modifier.weight(1f))
            StatCard(title = "累计拦截", value = totalBlocked.toString(), modifier = Modifier.weight(1f))
            StatCard(title = "生效规则", value = activeRuleCount.toString(), modifier = Modifier.weight(1f))
        }

        Card(modifier = Modifier.fillMaxWidth(), onClick = onOpenDns) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("DNS 网络过滤", style = MaterialTheme.typography.titleSmall)
                Text(text = dnsSummary, style = MaterialTheme.typography.bodySmall)
            }
        }

        Card(modifier = Modifier.fillMaxWidth(), onClick = onOpenSplash) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("开屏广告辅助", style = MaterialTheme.typography.titleSmall)
                Text(text = splashSummary, style = MaterialTheme.typography.bodySmall)
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("能力边界说明", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "DNS 过滤仅拦截 UDP 域名解析（上游截断时自动使用 TCP 回退），无法拦截 HTTPS 页面内容、同域名广告、内置 DoH/DoT 或所有视频广告；开屏辅助仅在您授权的应用及已启用规则范围内工作，无法保证拦截所有应用。",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}

@Composable
private fun StatCard(title: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier = modifier) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(text = title, style = MaterialTheme.typography.labelSmall)
            Text(text = value, style = MaterialTheme.typography.headlineSmall)
        }
    }
}
