plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

// Keep the readable top-level layout (MainActivity.kt, ui/, vpn/, accessibility/, rules/, database/)
// while syncing cleanly into build/adblocker-src so AGP/KSP never scan build/ recursively.
val syncedSourcesDir = layout.buildDirectory.dir("adblocker-src")

val syncAdBlockerSources = tasks.register<Sync>("syncAdBlockerSources") {
    from(projectDir) {
        include(
            "MainActivity.kt",
            "ui/**/*.kt",
            "vpn/**/*.kt",
            "accessibility/**/*.kt",
            "rules/**/*.kt",
            "database/**/*.kt",
        )
    }
    into(syncedSourcesDir)
}

android {
    namespace = "com.adblocker.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.adblocker.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    val keystorePath = System.getenv("ADBLOCKER_KEYSTORE_FILE")
    val hasReleaseSigning = !keystorePath.isNullOrBlank() && file(keystorePath).exists()

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = System.getenv("ADBLOCKER_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("ADBLOCKER_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("ADBLOCKER_KEY_PASSWORD") ?: ""
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        compose = true
    }

    sourceSets {
        getByName("main") {
            java.setSrcDirs(listOf("src/main/java"))
            kotlin.setSrcDirs(listOf(syncedSourcesDir.get().asFile))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

tasks.matching { task ->
    task.name == "preBuild" ||
        task.name.startsWith("ksp") ||
        task.name.contains("Kotlin") ||
        task.name.contains("Lint") ||
        task.name.contains("UnitTest")
}.configureEach {
    dependsOn(syncAdBlockerSources)
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    testImplementation("junit:junit:4.13.2")
}
