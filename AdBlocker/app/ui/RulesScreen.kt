package com.adblocker.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.adblocker.app.database.RuleSubscriptionEntity
import com.adblocker.app.rules.PresetRuleLibrary
import com.adblocker.app.rules.RuleConflict
import com.adblocker.app.rules.RuleCounts

@Composable
fun RulesScreen(
    presets: List<PresetRuleLibrary>,
    subscriptions: List<RuleSubscriptionEntity>,
    ruleCounts: RuleCounts,
    conflicts: List<RuleConflict>,
    updatingSubscriptionId: String?,
    onAddPreset: (PresetRuleLibrary) -> Unit,
    onAddCustomSubscription: (name: String, url: String) -> Unit,
    onToggleSubscriptionEnabled: (RuleSubscriptionEntity, Boolean) -> Unit,
    onRefreshSubscription: (RuleSubscriptionEntity) -> Unit,
    onDeleteSubscription: (String) -> Unit,
) {
    var customName by remember { mutableStateOf("") }
    var customUrl by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("生效规则分层统计（重启后自动从数据库恢复）", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "用户白名单 ${ruleCounts.userWhitelist} · 用户黑名单 ${ruleCounts.userBlacklist} · 订阅白名单 ${ruleCounts.subscriptionWhitelist} · 订阅黑名单 ${ruleCounts.subscriptionBlacklist}",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        text = "优先级：用户白名单 > 用户黑名单 > 订阅白名单 > 订阅黑名单 > 上游放行",
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            }
        }

        if (conflicts.isNotEmpty()) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("检测到 ${conflicts.size} 处黑白名单冲突（白名单优先）", style = MaterialTheme.typography.titleSmall)
                        conflicts.take(5).forEach { conflict ->
                            Text(
                                text = "${conflict.domain}：${conflict.whitelistRule} vs ${conflict.blacklistRule}（${conflict.sourcePair}）",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
            }
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("添加自定义规则订阅（Hosts / AdGuard DNS）", style = MaterialTheme.typography.titleSmall)
                    OutlinedTextField(
                        value = customName,
                        onValueChange = { customName = it },
                        label = { Text("订阅名称") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = customUrl,
                        onValueChange = { customUrl = it },
                        label = { Text("订阅 URL（https://...）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        enabled = updatingSubscriptionId == null,
                        onClick = {
                            val name = customName.trim()
                            val url = customUrl.trim()
                            if (name.isNotEmpty() && url.isNotEmpty()) {
                                onAddCustomSubscription(name, url)
                                customName = ""
                                customUrl = ""
                            }
                        },
                    ) {
                        Text("下载并保存订阅")
                    }
                }
            }
        }

        item {
            Text("内置官方规则库", style = MaterialTheme.typography.titleMedium)
        }
        items(presets, key = { it.id }) { preset ->
            val isUpdating = updatingSubscriptionId == preset.id
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(preset.name, style = MaterialTheme.typography.titleSmall)
                        Text(preset.description, style = MaterialTheme.typography.bodySmall)
                    }
                    Button(
                        enabled = updatingSubscriptionId == null,
                        onClick = { onAddPreset(preset) },
                    ) {
                        Text(if (isUpdating) "下载中…" else "添加")
                    }
                }
            }
        }

        item {
            Text("已保存订阅（原子替换，失败保留旧版本）", style = MaterialTheme.typography.titleMedium)
        }
        items(subscriptions, key = { it.id }) { sub ->
            val isUpdating = updatingSubscriptionId == sub.id
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${sub.name} ${sub.versionLabel ?: ""}".trim(),
                                style = MaterialTheme.typography.titleSmall,
                            )
                            Text(
                                text = "已保存 ${sub.ruleCount} 条 · ${sub.lastError ?: "状态正常"}",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                        Switch(
                            checked = sub.enabled,
                            onCheckedChange = { onToggleSubscriptionEnabled(sub, it) },
                        )
                    }
                    if (sub.unsupportedCount > 0) {
                        Text(
                            text = "已跳过 ${sub.unsupportedCount} 条不支持的规则格式（元素隐藏/正则/路径/修饰符）",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                        if (!sub.unsupportedSample.isNullOrBlank()) {
                            Text(
                                text = sub.unsupportedSample,
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            enabled = updatingSubscriptionId == null,
                            onClick = { onRefreshSubscription(sub) },
                        ) {
                            Text(if (isUpdating) "更新中…" else "手动更新")
                        }
                        OutlinedButton(
                            enabled = updatingSubscriptionId == null,
                            onClick = { onDeleteSubscription(sub.id) },
                        ) {
                            Text("删除")
                        }
                    }
                }
            }
        }
    }
}
