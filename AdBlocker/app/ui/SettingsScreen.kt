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
fun SettingsScreen(
    autoUpdateEnabled: Boolean,
    autoUpdateIntervalHours: Long,
    notificationDetailed: Boolean,
    onToggleAutoUpdate: (Boolean) -> Unit,
    onToggleNotificationDetailed: (Boolean) -> Unit,
    onOpenBatterySettings: () -> Unit,
    onEmergencyStopAll: () -> Unit,
    onClearLogs: () -> Unit,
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
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("规则自动更新（WorkManager）", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = if (autoUpdateEnabled) {
                            "已启用：每 $autoUpdateIntervalHours 小时在联网状态下检查并原子更新，失败保留旧版本"
                        } else {
                            "未启用定时更新任务"
                        },
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(checked = autoUpdateEnabled, onCheckedChange = onToggleAutoUpdate)
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("详细通知栏状态", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "Android 要求前台 VPN 运行时保留常驻通知；开启时显示上游 DNS 与规则数，关闭时切换为精简静默通知。",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(checked = notificationDetailed, onCheckedChange = onToggleNotificationDetailed)
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("紧急控制与电池优化", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "紧急停止会同时关闭本地 DNS VPN 与开屏辅助服务，并清除待确认提示。",
                    style = MaterialTheme.typography.bodySmall,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onEmergencyStopAll) {
                        Text("紧急停止全部服务")
                    }
                    OutlinedButton(onClick = onOpenBatterySettings) {
                        Text("电池优化设置")
                    }
                }
                OutlinedButton(onClick = onClearLogs) {
                    Text("清空拦截日志")
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("隐私与技术限制说明", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "本地过滤不上传浏览记录、不解密 HTTPS、不连接第三方远程 VPN。\n" +
                        "1. DNS 过滤无法拦截 HTTPS 页面内嵌内容、同域名广告、应用内置 DoH/DoT 或所有视频广告。\n" +
                        "2. 客户端侧当前仅拦截 UDP DNS（TCP 53 返回 RST 提示回退；上游截断时支持 TCP 回退）。\n" +
                        "3. Android 系统开启私人 DNS (DoT) 时可能绕过本地 VPN DNS。\n" +
                        "4. 开屏广告辅助仅作用于用户授权应用和已启用规则，无法保证拦截所有应用。",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}
