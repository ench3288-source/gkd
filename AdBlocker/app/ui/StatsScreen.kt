package com.adblocker.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.adblocker.app.database.AdBlockLog
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun StatsScreen(
    dnsBlocked: Int,
    dnsAllowed: Int,
    dnsErrors: Int,
    splashSkipped: Int,
    splashPending: Int,
    logs: List<AdBlockLog>,
    onClearLogs: () -> Unit,
) {
    val formatter = SimpleDateFormat("MM-dd HH:mm:ss", Locale.getDefault())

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
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text("真实统计概览（仅来自本地 Room 数据库）", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "DNS 拦截 $dnsBlocked · DNS 放行 $dnsAllowed · DNS 失败/超时 $dnsErrors",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        text = "开屏已跳过 $splashSkipped · 开屏待确认 $splashPending",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        text = "说明：不使用任何模拟数据，仅记录真实 DNS 解析与开屏辅助事件。",
                        style = MaterialTheme.typography.labelSmall,
                    )
                    OutlinedButton(onClick = onClearLogs) {
                        Text("清空统计日志")
                    }
                }
            }
        }

        item {
            Text("最近事件记录（${logs.size} 条）", style = MaterialTheme.typography.titleSmall)
        }

        if (logs.isEmpty()) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = "暂无真实拦截或解析记录",
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(16.dp),
                    )
                }
            }
        } else {
            items(logs, key = { it.id }) { log ->
                val actionLabel = when (log.action) {
                    "blocked" -> "拦截"
                    "allowed" -> "放行"
                    "error" -> "失败/超时"
                    "skipped" -> "已跳过"
                    "pending_confirm" -> "待确认"
                    else -> "忽略"
                }
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = "[${if (log.filterType == "dns") "DNS" else "开屏"} · $actionLabel] ${log.target}",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = formatter.format(Date(log.timestamp)),
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                        Text(
                            text = "${log.ruleName} · ${log.detail}",
                            style = MaterialTheme.typography.labelSmall,
                        )
                    }
                }
            }
        }
    }
}
