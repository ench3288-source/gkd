# AdBlocker（独立 Android 工程）

免 Root 的 Kotlin + Jetpack Compose Android 广告拦截应用，与仓库原有的 `gkd-*` 模块及 Web 预览版 (`src/`) 并存，互不破坏。

## 能力与限制说明

- **本地 UDP DNS 过滤**：通过 `VpnService` 仅路由虚拟 DNS 地址（`10.254.254.2/32` 与 `fd00:10:254::2/128`），不会劫持 `0.0.0.0/0` 或 `::/0`；IPv6/IPv4 UDP 校验和严格按 RFC 8200 / RFC 768 计算（IPv6 校验和永不为 0）。
- **TCP DNS 限制**：客户端侧**当前仅代理 UDP DNS**（遇到客户端 TCP 53 请求返回标准 RST 促使其回退 UDP；上游响应 `TC=1` 截断时自动使用 TCP 回退查询）。
- **过滤边界**：DNS 过滤无法拦截 HTTPS 页面内嵌内容、同域名广告、应用内置 DoH/DoT 或所有视频广告；系统开启“私人 DNS（DoT）”时可能绕过本地 DNS 过滤。
- **规则管理**：支持 Hosts 与 AdGuard DNS（`||domain^`、`@@||domain^`、`$important`）规则解析；不支持的元素隐藏、正则、URL 路径与复杂修饰符会明确计数并显示示例，不静默误处理。所有订阅规则持久化到 Room 数据库（`subscription_rules` 表），更新时事务原子替换，失败自动保留上一有效版本。
- **开屏广告辅助**：基于 `AccessibilityService`，默认开启手动确认模式（同时提供通知栏操作按钮与应用内确认卡片），仅在用户授权包名和已启用规则范围内工作，无法保证拦截所有应用的开屏广告。
- **自动更新**：接入 `WorkManager`（`RuleUpdateWorker`），联网时按周期执行；默认关闭，开启后真实调度。

## Gradle Wrapper 说明

当前 AI Studio 容器未安装 JDK/Gradle，无法在此直接生成二进制 `gradle-wrapper.jar`。仓库已提供校验过的 `gradle/wrapper/gradle-wrapper.properties`（Gradle `8.10.2`），在本地安装 Gradle 后执行一次即可生成完整 wrapper：

```bash
cd AdBlocker
gradle wrapper --gradle-version 8.10.2
```

## Android Studio 构建与生成 APK

1. 使用 Android Studio 打开 `AdBlocker/` 目录，等待 Gradle Sync 完成（JDK 17、Compile SDK 35）。
2. 运行单元测试：`./gradlew :app:testDebugUnitTest`（或 GitHub Actions 自动执行）。
3. 生成 Debug APK：`Build` → `Build Bundle(s) / APK(s)` → `Build APK(s)`，产物位于 `app/build/outputs/apk/debug/app-debug.apk`。
4. 生成 Release APK：`Build` → `Generate Signed Bundle / APK...` → 选择 `APK` → 配置签名密钥 → 选择 `release`。
5. 或直接推送到 GitHub 后在 Actions 中运行 **`Build AdBlocker APK`** 下载构建产物。

## 验证状态声明

- 单元测试源码位于 `app/src/test/java/com/adblocker/app/`（`DnsPacketParserTest`、`RuleEngineTest`、`AdRuleMatcherTest`）。
- 由于当前容器缺少 JDK、Gradle 与 Android SDK，**本次修改尚未在本地完成 Gradle 编译、单元测试运行或真机 VPN/无障碍验收**，需通过 Android Studio 或 GitHub Actions 实际执行确认。
