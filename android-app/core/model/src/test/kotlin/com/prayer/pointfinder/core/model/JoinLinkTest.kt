package com.prayer.pointfinder.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class JoinLinkTest {
    @Test fun parsesPrintedCodesAndLinks() {
        assertEquals("FOX123", JoinLink.code("fox-123"))
        assertEquals(JoinLink("FOX123"), JoinLink.parse(JoinLink.url("FOX123")))
        assertEquals(JoinLink("FOX123"), JoinLink.parse("https://pointfinder.ch/join/fox123"))
        assertEquals(JoinLink(null), JoinLink.parse("https://pointfinder.pt/join?v=1"))
        assertNull(JoinLink.parse("https://pointfinder.pt/join?v=2&code=FOX123"))
        assertNull(JoinLink.parse("https://elsewhere.example/join?code=FOX123"))
        assertNull(JoinLink.parse("https://pointfinder.pt/join/account"))
    }
}
