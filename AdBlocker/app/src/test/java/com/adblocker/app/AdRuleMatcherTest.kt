package com.adblocker.app

import com.adblocker.app.accessibility.AdRule
import com.adblocker.app.accessibility.AdRuleMatcher
import com.adblocker.app.accessibility.NodeInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class AdRuleMatcherTest {

    private val nodes = listOf(
        NodeInfo(id = "app:id/skip_btn", text = "跳过 3s", clickable = true, visible = true),
    )

    @Test
    fun rejectsUnauthorizedPackagesAndUntestedRules() {
        val matcher = AdRuleMatcher()
        val rule = AdRule(
            id = "r1",
            name = "Exact",
            packageName = "com.example.news",
            closeTextPrefix = "跳过",
            exact = true,
            tested = false,
        )

        assertNull(
            matcher.match(
                packageName = "com.example.news",
                activityId = "SplashActivity",
                nodes = nodes,
                rules = listOf(rule),
                authorizedPackages = emptySet(),
                allowFallback = false,
                testedOnly = false,
            ),
        )

        assertNull(
            matcher.match(
                packageName = "com.example.news",
                activityId = "SplashActivity",
                nodes = nodes,
                rules = listOf(rule),
                authorizedPackages = setOf("com.example.news"),
                allowFallback = false,
                testedOnly = true,
            ),
        )
    }

    @Test
    fun prefersExactRuleOverFallbackAndEnforcesCooldown() {
        val matcher = AdRuleMatcher(packageCooldownMs = 1500L)
        val fallback = AdRule(
            id = "fallback",
            name = "Fallback",
            packageName = "com.example.news",
            closeTextPrefix = "跳过",
            exact = false,
            tested = true,
        )
        val exact = AdRule(
            id = "exact",
            name = "Exact",
            packageName = "com.example.news",
            closeViewId = "app:id/skip_btn",
            closeTextPrefix = "跳过",
            exact = true,
            tested = true,
            cooldownMs = 2000L,
        )

        val matched = matcher.match(
            packageName = "com.example.news",
            activityId = "SplashActivity",
            nodes = nodes,
            rules = listOf(fallback, exact),
            authorizedPackages = setOf("com.example.news"),
            allowFallback = true,
            testedOnly = true,
            nowMs = 10_000L,
        )
        assertNotNull(matched)
        assertEquals("exact", matched!!.first.id)

        matcher.recordTriggered("exact", "com.example.news", nowMs = 10_000L)
        assertNull(
            matcher.match(
                packageName = "com.example.news",
                activityId = "SplashActivity",
                nodes = nodes,
                rules = listOf(fallback, exact),
                authorizedPackages = setOf("com.example.news"),
                allowFallback = true,
                testedOnly = true,
                nowMs = 10_500L,
            ),
        )
    }
}
