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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.adblocker.app.database.RuleSubscriptionEntity
import com.adblocker.app.rules.PresetRuleLibrary

@Composable
fun RulesScreen(
    presets: List<PresetRuleLibrary>,
    subscriptions: List<RuleSubscriptionEntity>,
    onAddPreset: (PresetRuleLibrary) -> Unit,
    onRefreshSubscription: (RuleSubscriptionEntity) -> Unit,
    onDeleteSubscription: (String) -> Unit,
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text("内置官方规则库", style = MaterialTheme.typography.titleMedium)
        }
        items(presets, key = { it.id }) { preset ->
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
                    Button(onClick = { onAddPreset(preset) }) {
                        Text("添加")
                    }
                }
            }
        }

        item {
            Text("已添加订阅（更新失败自动保留旧版本）", style = MaterialTheme.typography.titleMedium)
        }
        items(subscriptions, key = { it.id }) { sub ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = "${sub.name} ${sub.versionLabel ?: ""}".trim(),
                        style = MaterialTheme.typography.titleSmall,
                    )
                    Text(
                        text = "规则 ${sub.ruleCount} 条 · ${sub.lastError ?: "状态正常"}",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { onRefreshSubscription(sub) }) {
                            Text("手动更新")
                        }
                        OutlinedButton(onClick = { onDeleteSubscription(sub.id) }) {
                            Text("删除")
                        }
                    }
                }
            }
        }
    }
}
