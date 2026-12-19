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
import com.adblocker.app.accessibility.PendingConfirmInfo
import com.adblocker.app.database.AuthorizedAppEntity
import com.adblocker.app.database.SplashRuleEntity

@Composable
fun SplashScreen(
    splashEnabled: Boolean,
    accessibilityGranted: Boolean,
    accessibilityConnected: Boolean,
    manualConfirmMode: Boolean,
    allowFallbackRules: Boolean,
    testedRulesOnly: Boolean,
    authorizedApps: List<AuthorizedAppEntity>,
    rules: List<SplashRuleEntity>,
    pendingConfirmation: PendingConfirmInfo?,
    onToggleSplash: (Boolean) -> Unit,
    onToggleManualConfirm: (Boolean) -> Unit,
    onToggleAllowFallback: (Boolean) -> Unit,
    onToggleTestedOnly: (Boolean) -> Unit,
    onOpenAccessibilitySettings: () -> Unit,
    onEmergencyStop: () -> Unit,
    onConfirmPending: () -> Unit,
    onDismissPending: () -> Unit,
    onAddAuthorizedApp: (packageName: String, label: String) -> Unit,
    onToggleAuthorizedApp: (AuthorizedAppEntity, Boolean) -> Unit,
    onDeleteAuthorizedApp: (String) -> Unit,
    onAddRule: (name: String, packageName: String, closeTextPrefix: String, closeViewId: String, exact: Boolean, tested: Boolean) -> Unit,
    onToggleRuleEnabled: (SplashRuleEntity, Boolean) -> Unit,
    onToggleRuleTested: (SplashRuleEntity, Boolean) -> Unit,
    onDeleteRule: (String) -> Unit,
) {
    var pkgInput by remember { mutableStateOf("") }
    var pkgLabelInput by remember { mutableStateOf("") }
    var ruleNameInput by remember { mutableStateOf("") }
    var rulePkgInput by remember { mutableStateOf("") }
    var ruleTextInput by remember { mutableStateOf("") }
    var ruleViewIdInput by remember { mutableStateOf("") }
    var ruleExact by remember { mutableStateOf(true) }
    var ruleTested by remember { mutableStateOf(false) }

    val effectiveEnabled = splashEnabled && accessibilityGranted
    val permissionText = when {
        !accessibilityGranted -> "系统无障碍权限：未授权（功能当前不可生效）"
        accessibilityConnected -> "系统无障碍权限：已授权且服务已连接"
        else -> "系统无障碍权限：已授权（等待系统绑定服务）"
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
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
                        Column(modifier = Modifier.weight(1f)) {
                            Text("开屏广告识别服务", style = MaterialTheme.typography.titleMedium)
                            Text(permissionText, style = MaterialTheme.typography.bodySmall)
                        }
                        Switch(
                            checked = effectiveEnabled,
                            onCheckedChange = onToggleSplash,
                        )
                    }
                    Text(
                        text = "已授权应用 ${authorizedApps.count { it.enabled }} 个 · 已启用规则 ${rules.count { it.enabled }} 条（无法保证拦截所有应用的开屏广告）",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = onOpenAccessibilitySettings) {
                            Text(if (accessibilityGranted) "查看无障碍设置" else "前往无障碍授权")
                        }
                        OutlinedButton(onClick = onEmergencyStop) {
                            Text("紧急停止")
                        }
                    }
                }
            }
        }

        if (pendingConfirmation != null) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("待确认：检测到疑似开屏广告关闭按钮", style = MaterialTheme.typography.titleSmall)
                        Text(
                            text = "应用：${pendingConfirmation.packageName} · 规则：${pendingConfirmation.ruleName}",
                            style = MaterialTheme.typography.bodySmall,
                        )
                        Text(
                            text = "目标控件：${pendingConfirmation.nodeText.ifBlank { pendingConfirmation.nodeId.ifBlank { "关闭按钮" } }}",
                            style = MaterialTheme.typography.bodySmall,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = onConfirmPending) {
                                Text("确认跳过")
                            }
                            OutlinedButton(onClick = onDismissPending) {
                                Text("忽略")
                            }
                        }
                    }
                }
            }
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    SwitchRow(
                        title = "手动确认模式（推荐，默认开启）",
                        subtitle = "命中按钮后通过通知与本页卡片等待用户确认，避免误触",
                        checked = manualConfirmMode,
                        onCheckedChange = onToggleManualConfirm,
                    )
                    SwitchRow(
                        title = "仅允许已验证规则",
                        subtitle = "默认开启；未标记“已验证”的规则不会触发",
                        checked = testedRulesOnly,
                        onCheckedChange = onToggleTestedOnly,
                    )
                    SwitchRow(
                        title = "允许兜底（非精确）规则",
                        subtitle = "默认关闭；精确规则始终优先于兜底规则",
                        checked = allowFallbackRules,
                        onCheckedChange = onToggleAllowFallback,
                    )
                }
            }
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("授权监测应用（白名单范围）", style = MaterialTheme.typography.titleSmall)
                    OutlinedTextField(
                        value = pkgInput,
                        onValueChange = { pkgInput = it },
                        label = { Text("应用包名（如 com.example.news）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = pkgLabelInput,
                        onValueChange = { pkgLabelInput = it },
                        label = { Text("备注名称（可选）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = {
                            val cleanPkg = pkgInput.trim()
                            if (cleanPkg.contains('.')) {
                                onAddAuthorizedApp(cleanPkg, pkgLabelInput.trim())
                                pkgInput = ""
                                pkgLabelInput = ""
                            }
                        },
                    ) {
                        Text("添加授权应用")
                    }
                }
            }
        }

        items(authorizedApps, key = { "app_${it.packageName}" }) { app ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(app.label.ifBlank { app.packageName }, style = MaterialTheme.typography.bodyMedium)
                        Text(app.packageName, style = MaterialTheme.typography.labelSmall)
                    }
                    Switch(
                        checked = app.enabled,
                        onCheckedChange = { onToggleAuthorizedApp(app, it) },
                    )
                    OutlinedButton(onClick = { onDeleteAuthorizedApp(app.packageName) }) {
                        Text("删除")
                    }
                }
            }
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("开屏广告规则管理", style = MaterialTheme.typography.titleSmall)
                    OutlinedTextField(
                        value = ruleNameInput,
                        onValueChange = { ruleNameInput = it },
                        label = { Text("规则名称") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = rulePkgInput,
                        onValueChange = { rulePkgInput = it },
                        label = { Text("目标包名（必须在上方授权）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = ruleTextInput,
                        onValueChange = { ruleTextInput = it },
                        label = { Text("关闭按钮文本前缀（如 跳过）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = ruleViewIdInput,
                        onValueChange = { ruleViewIdInput = it },
                        label = { Text("按钮 View ID（可选，精确规则推荐）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    SwitchRow(
                        title = "精确规则",
                        subtitle = "关闭则视为兜底规则",
                        checked = ruleExact,
                        onCheckedChange = { ruleExact = it },
                    )
                    SwitchRow(
                        title = "已测试验证",
                        subtitle = "仅在您确认规则安全后开启",
                        checked = ruleTested,
                        onCheckedChange = { ruleTested = it },
                    )
                    Button(
                        onClick = {
                            val name = ruleNameInput.trim()
                            val pkg = rulePkgInput.trim()
                            val txt = ruleTextInput.trim()
                            val vid = ruleViewIdInput.trim()
                            if (name.isNotEmpty() && pkg.contains('.') && (txt.isNotEmpty() || vid.isNotEmpty())) {
                                onAddRule(name, pkg, txt, vid, ruleExact, ruleTested)
                                ruleNameInput = ""
                                rulePkgInput = ""
                                ruleTextInput = ""
                                ruleViewIdInput = ""
                            }
                        },
                    ) {
                        Text("保存开屏规则")
                    }
                }
            }
        }

        items(rules, key = { "rule_${it.id}" }) { rule ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(rule.name, style = MaterialTheme.typography.titleSmall)
                            Text(
                                text = "${rule.packageName} · ${if (rule.exact) "精确" else "兜底"} · ${if (rule.tested) "已验证" else "未验证"}",
                                style = MaterialTheme.typography.labelSmall,
                            )
                            Text(
                                text = "匹配：${listOfNotNull(rule.closeTextPrefix?.takeIf { it.isNotBlank() }?.let { "文本'$it'" }, rule.closeViewId?.takeIf { it.isNotBlank() }?.let { "ID=$it" }).joinToString(" + ")}",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                        Switch(
                            checked = rule.enabled,
                            onCheckedChange = { onToggleRuleEnabled(rule, it) },
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { onToggleRuleTested(rule, !rule.tested) }) {
                            Text(if (rule.tested) "标为未验证" else "标为已验证")
                        }
                        OutlinedButton(onClick = { onDeleteRule(rule.id) }) {
                            Text("删除")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SwitchRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium)
            Text(subtitle, style = MaterialTheme.typography.labelSmall)
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
