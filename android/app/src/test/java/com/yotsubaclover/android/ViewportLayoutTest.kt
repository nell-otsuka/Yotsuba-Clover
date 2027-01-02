package com.yotsubaclover.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ViewportLayoutTest {
    @Test
    fun scalesAndClampsViewportRect() {
        val bounds = ViewportLayout.computePixelBounds(
            rect = ViewportRect(x = 10.0, y = 20.0, width = 200.0, height = 100.0, dpr = 2.0, visible = true),
            density = 2.0f,
            containerWidth = 500,
            containerHeight = 400,
            fillParent = false
        )
        assertTrue(bounds.visible)
        assertEquals(20, bounds.left)
        assertEquals(40, bounds.top)
        assertEquals(400, bounds.width)
        assertEquals(200, bounds.height)
    }

    @Test
    fun hidesEmptyOrOffscreenRects() {
        val hidden = ViewportLayout.computePixelBounds(
            rect = ViewportRect(x = 0.0, y = 0.0, width = 100.0, height = 100.0, dpr = 2.0, visible = false),
            density = 2.0f,
            containerWidth = 500,
            containerHeight = 400,
            fillParent = false
        )
        assertFalse(hidden.visible)

        val offscreen = ViewportLayout.computePixelBounds(
            rect = ViewportRect(x = 400.0, y = 0.0, width = 100.0, height = 100.0, dpr = 2.0, visible = true),
            density = 2.0f,
            containerWidth = 500,
            containerHeight = 400,
            fillParent = false
        )
        assertFalse(offscreen.visible)
    }

    @Test
    fun fillsParentInFullscreenOrPip() {
        val bounds = ViewportLayout.computePixelBounds(
            rect = ViewportRect(x = 0.0, y = 0.0, width = 0.0, height = 0.0, dpr = 1.0, visible = false),
            density = 2.0f,
            containerWidth = 1920,
            containerHeight = 1080,
            fillParent = true
        )
        assertTrue(bounds.visible)
        assertEquals(0, bounds.left)
        assertEquals(0, bounds.top)
        assertEquals(1920, bounds.width)
        assertEquals(1080, bounds.height)
    }
}
