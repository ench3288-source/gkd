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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun HomeScreen(
    protectionEnabled: Boolean,
    dnsRunning: Boolean,
    splashEnabled: Boolean,
    todayBlocked: Int,
    totalBlocked: Int,
    activeRuleCount: Int,
    onToggleProtection: (Boolean) -> Unit,
    onOpenDns: () -> Unit,
    onOpenSplash: () -> Unit,
    onOpenRules: () -> Unit,
) {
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
                        text = if (protectionEnabled) "保护已开启" else "保护未启用",
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        text = "无需 Root · 整合 DNS 过滤、开屏辅助与规则管理",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(
                    checked = protectionEnabled,
                    onCheckedChange = onToggleProtection,
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(onClick = { onToggleProtection(!protectionEnabled) }) {
                    Text(if (protectionEnabled) "一键关闭全部" else "一键开启保护")
                }
                OutlinedButton(onClick = onOpenRules) {
                    Text("规则中心")
                }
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
                Text(
                    text = if (dnsRunning) "本地 VPN 过滤运行中" else "未运行（点击配置与授权）",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }

        Card(modifier = Modifier.fillMaxWidth(), onClick = onOpenSplash) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("开屏广告辅助", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = if (splashEnabled) "已启用（默认手动确认模式）" else "未启用（点击配置授权范围）",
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
