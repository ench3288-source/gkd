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
import com.adblocker.app.database.DnsDomainEntity
import com.adblocker.app.rules.RuleRepository
import com.adblocker.app.vpn.VpnRunState

@Composable
fun DnsScreen(
    vpnState: VpnRunState,
    upstreamHost: String,
    fallbackUpstreamHost: String,
    lastError: String?,
    entries: List<DnsDomainEntity>,
    onToggleDns: (Boolean) -> Unit,
    onSaveUpstreams: (primary: String, fallback: String) -> Unit,
    onAddDomain: (domain: String, listType: String) -> Unit,
    onDeleteDomain: (domain: String) -> Unit,
) {
    val dnsRunning = vpnState == VpnRunState.RUNNING
    var domainInput by remember { mutableStateOf("") }
    var domainError by remember { mutableStateOf<String?>(null) }
    var primaryInput by remember(upstreamHost) { mutableStateOf(upstreamHost) }
    var fallbackInput by remember(fallbackUpstreamHost) { mutableStateOf(fallbackUpstreamHost) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("DNS 过滤服务", style = MaterialTheme.typography.titleMedium)
                        val stateLabel = when (vpnState) {
                            VpnRunState.RUNNING -> "运行中 · 仅路由虚拟 UDP DNS 地址"
                            VpnRunState.STARTING -> "正在请求授权或启动中…"
                            VpnRunState.ERROR -> "启动失败"
                            VpnRunState.STOPPED -> "已停止（系统正常直连）"
                        }
                        Text(stateLabel, style = MaterialTheme.typography.bodySmall)
                    }
                    Switch(checked = dnsRunning, onCheckedChange = onToggleDns)
                }
                if (!lastError.isNullOrBlank()) {
                    Text(
                        text = lastError,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                Text(
                    text = "限制说明：当前客户端侧仅拦截 UDP DNS（TCP 53 返回 RST 促使回退 UDP；上游截断 TC=1 时支持 TCP 回退）。如系统开启“私人 DNS (DoT)”或应用内置 DoH，可能绕过本地 DNS 过滤。",
                    style = MaterialTheme.typography.labelSmall,
                )
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("上游 DNS 服务器", style = MaterialTheme.typography.titleSmall)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedTextField(
                        value = primaryInput,
                        onValueChange = { primaryInput = it },
                        label = { Text("主上游") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = fallbackInput,
                        onValueChange = { fallbackInput = it },
                        label = { Text("备用上游") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
                OutlinedButton(
                    onClick = { onSaveUpstreams(primaryInput.trim(), fallbackInput.trim()) },
                ) {
                    Text("保存上游 DNS")
                }
            }
        }

        OutlinedTextField(
            value = domainInput,
            onValueChange = {
                domainInput = it
                domainError = null
            },
            label = { Text("域名（如 *.ads.example.com）") },
            supportingText = domainError?.let { err -> { Text(err) } },
            isError = domainError != null,
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    val normalized = RuleRepository.normalizeUserDomain(domainInput)
                    if (normalized == null) {
                        domainError = "请输入合法域名（如 ads.example.com 或 *.example.com）"
                    } else {
                        onAddDomain(normalized, "blacklist")
                        domainInput = ""
                        domainError = null
                    }
                },
            ) {
                Text("加入黑名单")
            }
            OutlinedButton(
                onClick = {
                    val normalized = RuleRepository.normalizeUserDomain(domainInput)
                    if (normalized == null) {
                        domainError = "请输入合法域名（如 safe.example.com）"
                    } else {
                        onAddDomain(normalized, "whitelist")
                        domainInput = ""
                        domainError = null
                    }
                },
            ) {
                Text("加入白名单（优先）")
            }
        }

        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(entries, key = { it.domain }) { item ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.domain, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                text = if (item.listType == "whitelist") "用户白名单 · 最高优先级放行" else "用户黑名单 · 拦截",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                        OutlinedButton(onClick = { onDeleteDomain(item.domain) }) {
                            Text("删除")
                        }
                    }
                }
            }
        }
    }
}
