package com.yotsubaclover.android

import kotlin.math.roundToInt

data class ViewportRect(
    val x: Double,
    val y: Double,
    val width: Double,
    val height: Double,
    val dpr: Double,
    val visible: Boolean
)

data class PixelBounds(
    val left: Int,
    val top: Int,
    val width: Int,
    val height: Int,
    val visible: Boolean
)

object ViewportLayout {
    fun computePixelBounds(
        rect: ViewportRect,
        density: Float,
        containerWidth: Int,
        containerHeight: Int,
        fillParent: Boolean
    ): PixelBounds {
        if (containerWidth <= 0 || containerHeight <= 0) {
            return PixelBounds(0, 0, 0, 0, false)
        }
        if (fillParent) {
            return PixelBounds(0, 0, containerWidth, containerHeight, true)
        }
        if (!rect.visible || rect.width <= 0.0 || rect.height <= 0.0) {
            return PixelBounds(0, 0, 0, 0, false)
        }
        val scale = if (density > 0f) density.toDouble() else 1.0
        val rawLeft = (rect.x * scale).roundToInt()
        val rawTop = (rect.y * scale).roundToInt()
        val rawRight = ((rect.x + rect.width) * scale).roundToInt()
        val rawBottom = ((rect.y + rect.height) * scale).roundToInt()

        val left = rawLeft.coerceIn(0, containerWidth)
        val top = rawTop.coerceIn(0, containerHeight)
        val right = rawRight.coerceIn(0, containerWidth)
        val bottom = rawBottom.coerceIn(0, containerHeight)
        val width = right - left
        val height = bottom - top

        return if (width > 0 && height > 0) {
            PixelBounds(left, top, width, height, true)
        } else {
            PixelBounds(0, 0, 0, 0, false)
        }
    }
}
