<script setup lang="ts">
// A blizzard around the model: cientos' <Precipitation> moves the flakes, tuned for a dense,
// fast, gusting snowfall. Under WebGPU, three draws `Points` one pixel wide whatever their
// size, so its points are hidden and the same positions are drawn as soft, sized sprites.
import { Precipitation } from '@tresjs/cientos'
import { useLoop } from '@tresjs/core'
import { CanvasTexture, InstancedBufferAttribute, Sprite, SRGBColorSpace, type Points } from 'three'
import { instancedBufferAttribute } from 'three/tsl'
import { PointsNodeMaterial } from 'three/webgpu'
import { onUnmounted, useTemplateRef, watch } from 'vue'

// The area is wider than the camera's distance from the model, so the storm surrounds the
// viewer and flakes stream past close up. Speed and randomness are per frame: up to ~6 m/s
// down and ±3 m/s sideways at 60 fps — wind-driven, not drifting.
const BLIZZARD = {
  count: 20000,
  area: [26, 14, 26] as [number, number, number],
  speed: 0.6,
  randomness: 1,
  size: 0.035,
  opacity: 0.85
}

/** A soft round flake: opaque in the middle, fading to nothing at the rim. */
const createFlakeTexture = () => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')
  if (context) {
    const glow = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)')
    glow.addColorStop(0.35, 'rgba(255, 255, 255, 0.8)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.fillStyle = glow
    context.fillRect(0, 0, 64, 64)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

const flakeTexture = createFlakeTexture()
const material = new PointsNodeMaterial({
  map: flakeTexture,
  size: BLIZZARD.size,
  sizeAttenuation: true,
  transparent: true,
  depthWrite: false,
  opacity: BLIZZARD.opacity
})
const flakes = new Sprite(material)
flakes.count = BLIZZARD.count
flakes.frustumCulled = false

// The precipitation updates its position array in place every frame; the sprites read the
// same array, so they only need telling that it changed.
const precipitation = useTemplateRef<{ instance?: Points }>('precipitation')
let positions: InstancedBufferAttribute | null = null

watch(
  () => precipitation.value?.instance,
  (points) => {
    if (!points) return
    points.visible = false
    positions = new InstancedBufferAttribute(points.geometry.attributes.position.array, 3)
    material.positionNode = instancedBufferAttribute(positions)
    material.needsUpdate = true
  },
  { immediate: true }
)

const { onBeforeRender } = useLoop()
// After the precipitation's own update (priority 0) has moved the flakes this frame.
onBeforeRender(() => {
  if (positions) positions.needsUpdate = true
}, 1)

onUnmounted(() => {
  material.dispose()
  flakeTexture.dispose()
})
</script>

<template>
  <Precipitation
    ref="precipitation"
    :count="BLIZZARD.count"
    :area="BLIZZARD.area"
    :speed="BLIZZARD.speed"
    :randomness="BLIZZARD.randomness"
  />
  <primitive :object="flakes" />
</template>
