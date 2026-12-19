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

@Composable
fun DnsScreen(
    dnsEnabled: Boolean,
    upstreamHost: String,
    entries: List<DnsDomainEntity>,
    onToggleDns: (Boolean) -> Unit,
    onAddDomain: (domain: String, listType: String) -> Unit,
    onDeleteDomain: (domain: String) -> Unit,
) {
    var domainInput by remember { mutableStateOf("") }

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
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("DNS 过滤服务", style = MaterialTheme.typography.titleMedium)
                    Text("当前上游：$upstreamHost（仅路由 DNS 地址）", style = MaterialTheme.typography.bodySmall)
                }
                Switch(checked = dnsEnabled, onCheckedChange = onToggleDns)
            }
        }

        OutlinedTextField(
            value = domainInput,
            onValueChange = { domainInput = it },
            label = { Text("域名（如 *.ads.example.com）") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    val clean = domainInput.trim()
                    if (clean.isNotEmpty()) {
                        onAddDomain(clean, "blacklist")
                        domainInput = ""
                    }
                },
            ) {
                Text("加入黑名单")
            }
            OutlinedButton(
                onClick = {
                    val clean = domainInput.trim()
                    if (clean.isNotEmpty()) {
                        onAddDomain(clean, "whitelist")
                        domainInput = ""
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
                                text = if (item.listType == "whitelist") "白名单 · 优先放行" else "黑名单 · 拦截",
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
