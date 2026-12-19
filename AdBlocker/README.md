# AdBlocker（独立 Android 目标结构）

本目录严格按照您提供的目标结构组织，与仓库原有的 `gkd-*` 多模块工程以及当前可实时预览的 Web 版 (`src/`) 并存，互不破坏。

## 目录结构

```
AdBlocker/
├── app/
│   ├── ui/
│   │   ├── HomeScreen.kt
│   │   ├── DnsScreen.kt
│   │   ├── SplashScreen.kt
│   │   ├── RulesScreen.kt
│   │   └── SettingsScreen.kt
│   ├── vpn/
│   │   ├── DnsVpnService.kt
│   │   ├── DnsPacketParser.kt
│   │   └── DnsProxy.kt
│   ├── accessibility/
│   │   ├── AdDetectionService.kt
│   │   └── AdRuleMatcher.kt
│   ├── rules/
│   │   ├── RuleRepository.kt
│   │   └── RuleUpdater.kt
│   ├── database/
│   │   ├── AppDatabase.kt
│   │   └── AdBlockLog.kt
│   ├── MainActivity.kt
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       └── res/xml/ad_detection_service.xml
├── build.gradle.kts
└── settings.gradle.kts
```

## 说明

- 本地使用 Android Studio 打开 `AdBlocker/` 即可直接执行 Gradle 构建与真机签名打包。
- 当前 AI Studio 容器为 Web/Node.js 环境，无法直接运行 Gradle 或安装 APK；所有 Kotlin 模块尚未经过原生 Gradle 编译与真机验证。
