<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{ activeKey: string }>()
const selection = ref<HTMLElement>()
let target: { left: number; top: number; width: number; height: number } | undefined
let motion: Animation | undefined
let resize: ResizeObserver | undefined

function sync(animate: boolean) {
  const glass = selection.value
  const track = glass?.parentElement
  if (!glass || !track) return
  const active = track.querySelector('button.active')
  if (!active || !track.clientWidth) {
    motion?.cancel()
    target = undefined
    glass.hidden = true
    return
  }

  const trackBounds = track.getBoundingClientRect()
  const buttonBounds = active.getBoundingClientRect()
  const origin = trackBounds.left + track.clientLeft
  const left = buttonBounds.left - origin
  const top = buttonBounds.top - trackBounds.top - track.clientTop
  const { width, height } = buttonBounds
  if (
    target?.left === left &&
    target.top === top &&
    target.width === width &&
    target.height === height
  ) {
    return
  }

  // 按压在内层独立缩放，取外层当前几何以接续快速切换。
  const previous = glass.hidden ? null : glass.getBoundingClientRect()
  target = { left, top, width, height }
  motion?.cancel()
  glass.hidden = false
  glass.style.top = top + 'px'
  glass.style.width = width + 'px'
  glass.style.height = height + 'px'
  glass.style.transform = `translateX(${left}px)`
  if (!animate || !previous || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return
  }

  const start = previous.left - origin
  const distance = left - start
  const stretch = Math.min(Math.abs(distance) * 0.12, 16)
  const middleWidth = previous.width + (width - previous.width) * 0.64 + stretch
  const fitInside = (x: number, size: number) => Math.max(0, Math.min(x, track.clientWidth - size))
  const middle = fitInside(start + distance * 0.64 - stretch / 2, middleWidth)
  const overshoot = fitInside(left + Math.sign(distance) * 4, width)

  motion = glass.animate(
    [
      {
        transform: `translateX(${start}px) scaleY(${previous.height / height})`,
        width: previous.width + 'px',
      },
      {
        transform: `translateX(${middle}px) scaleY(.92)`,
        width: middleWidth + 'px',
        offset: 0.52,
      },
      {
        transform: `translateX(${overshoot}px) scaleY(1.02)`,
        width: width + 'px',
        offset: 0.83,
      },
      { transform: `translateX(${left}px)`, width: width + 'px' },
    ],
    { duration: 460, easing: 'cubic-bezier(.24, .58, .34, 1)' },
  )
}

watch(
  () => props.activeKey,
  () => sync(true),
  { flush: 'post' },
)
onMounted(() => {
  const track = selection.value?.parentElement
  if (!track) return
  sync(false)
  resize = new ResizeObserver(() => sync(false))
  resize.observe(track)
  track.querySelectorAll('button').forEach((button) => resize?.observe(button))
})
onBeforeUnmount(() => {
  resize?.disconnect()
  motion?.cancel()
})
</script>

<template>
  <span ref="selection" class="workbenchGlassSelection" aria-hidden="true" hidden>
    <span class="workbenchGlassSurface"></span>
  </span>
</template>
