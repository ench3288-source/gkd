package com.adblocker.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
fun SplashScreen(
    splashEnabled: Boolean,
    manualConfirmMode: Boolean,
    authorizedPackageCount: Int,
    exactRuleCount: Int,
    onToggleSplash: (Boolean) -> Unit,
    onToggleManualConfirm: (Boolean) -> Unit,
    onOpenAccessibilitySettings: () -> Unit,
    onEmergencyStop: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("开屏广告识别服务", style = MaterialTheme.typography.titleMedium)
                    Switch(checked = splashEnabled, onCheckedChange = onToggleSplash)
                }
                Text(
                    text = "仅监测用户授权应用范围（$authorizedPackageCount 个应用），优先使用精确规则（$exactRuleCount 条）",
                    style = MaterialTheme.typography.bodySmall,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onOpenAccessibilitySettings) {
                        Text("前往无障碍授权")
                    }
                    OutlinedButton(onClick = onEmergencyStop) {
                        Text("立即关闭服务")
                    }
                }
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
                    Text("手动确认模式（推荐）", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "命中关闭按钮后先通知用户确认，避免误触正常界面",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(checked = manualConfirmMode, onCheckedChange = onToggleManualConfirm)
            }
        }
    }
}
