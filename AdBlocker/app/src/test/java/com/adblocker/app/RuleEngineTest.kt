package com.adblocker.app

import com.adblocker.app.rules.RuleRepository
import com.adblocker.app.rules.RuleUpdater
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RuleEngineTest {

    @Test
    fun parsesHostsAndAdGuardRulesAndReportsUnsupportedFormats() {
        val raw = """
            ! Title: Sample Filter
            ! Version: 2026.12.19
            # comment line
            0.0.0.0 ad.hosts.example
            127.0.0.1 localhost
            ||tracker.example.com^
            @@||safe.example.com^
            ||important.example.net^${'$'}important
            example.com##.ad-banner
            /regex-ad-[0-9]+/
            ||badmod.example.com^${'$'}redirect=empty
            ||withpath.example.com/ad.js
        """.trimIndent()

        val parsed = RuleUpdater().parseAbpOrHosts(raw)
        assertEquals("Sample Filter", parsed.title)
        assertEquals("2026.12.19", parsed.version)
        assertTrue("ad.hosts.example" in parsed.blockDomains)
        assertTrue("*.tracker.example.com" in parsed.blockDomains)
        assertTrue("*.important.example.net" in parsed.blockDomains)
        assertTrue("*.safe.example.com" in parsed.allowDomains)
        assertFalse("localhost" in parsed.blockDomains)
        assertEquals(4, parsed.unsupportedCount)
        assertEquals(4, parsed.unsupportedSamples.size)
    }

    @Test
    fun enforcesStrictFourBucketPriorityAndAtomicReplacement() {
        val repo = RuleRepository()
        repo.rebuildSnapshot(
            userBlacklist = listOf("user-blocked.example", "override.example"),
            userWhitelist = listOf("override.example"),
            subscriptionBlock = listOf("*.ads.example", "sub-allow.example"),
            subscriptionAllow = listOf("sub-allow.example", "user-blocked.example"),
        )

        val d1 = repo.evaluate("override.example")
        assertFalse(d1.blocked)
        assertEquals("user_whitelist", d1.source)

        val d2 = repo.evaluate("user-blocked.example")
        assertTrue(d2.blocked)
        assertEquals("user_blacklist", d2.source)

        val d3 = repo.evaluate("sub-allow.example")
        assertFalse(d3.blocked)
        assertEquals("subscription_whitelist", d3.source)

        val d4 = repo.evaluate("a.ads.example")
        assertTrue(d4.blocked)
        assertEquals("subscription_blacklist", d4.source)

        // Updating subscription snapshot removes stale subscription allow/block rules cleanly.
        repo.rebuildSnapshot(
            userBlacklist = listOf("user-blocked.example", "override.example"),
            userWhitelist = listOf("override.example"),
            subscriptionBlock = emptyList(),
            subscriptionAllow = emptyList(),
        )
        assertEquals("upstream", repo.evaluate("a.ads.example").source)
        assertEquals("upstream", repo.evaluate("sub-allow.example").source)
        assertEquals("user_whitelist", repo.evaluate("override.example").source)
    }

    @Test
    fun detectsAllowBlockConflicts() {
        val repo = RuleRepository()
        repo.rebuildSnapshot(
            userBlacklist = listOf("*.ads.example"),
            userWhitelist = listOf("ok.ads.example"),
            subscriptionBlock = emptyList(),
            subscriptionAllow = emptyList(),
        )
        val conflicts = repo.detectConflicts()
        assertEquals(1, conflicts.size)
        assertEquals("ok.ads.example", conflicts[0].domain)
    }
}
