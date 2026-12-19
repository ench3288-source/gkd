package com.adblocker.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
    notificationEnabled: Boolean,
    onToggleAutoUpdate: (Boolean) -> Unit,
    onToggleNotification: (Boolean) -> Unit,
    onOpenBatterySettings: () -> Unit,
    onClearLogs: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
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
                    Text("规则自动更新", style = MaterialTheme.typography.titleSmall)
                    Text("联网后按周期检查远程订阅并保留旧版本回滚", style = MaterialTheme.typography.bodySmall)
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
                    Text("通知栏运行状态", style = MaterialTheme.typography.titleSmall)
                    Text("常驻显示今日拦截数与一键停止操作", style = MaterialTheme.typography.bodySmall)
                }
                Switch(checked = notificationEnabled, onCheckedChange = onToggleNotification)
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("电池优化与隐私说明", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "本地过滤不上传浏览记录、不解密 HTTPS、不连接第三方远程 VPN。如后台服务被系统休眠，可按需放宽电池优化限制。",
                    style = MaterialTheme.typography.bodySmall,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onOpenBatterySettings) {
                        Text("电池优化设置")
                    }
                    OutlinedButton(onClick = onClearLogs) {
                        Text("清空拦截日志")
                    }
                }
            }
        }
    }
}
