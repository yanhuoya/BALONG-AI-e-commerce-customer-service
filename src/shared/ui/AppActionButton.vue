<script setup lang="ts">
import { ElButton } from 'element-plus'

withDefaults(
  defineProps<{
    tone?: 'primary' | 'warning' | 'success' | 'danger'
    stretch?: boolean
    highlight?: boolean
  }>(),
  { tone: 'primary' },
)
</script>

<template>
  <ElButton
    type="primary"
    class="appActionButton"
    :class="{ isStretched: stretch, isHighlighted: highlight }"
    :data-tone="tone"
  >
    <slot />
  </ElButton>
</template>

<style scoped>
.appActionButton.el-button {
  --actionButtonColor: #2456d8;
  --el-button-bg-color: var(--actionButtonColor);
  --el-button-border-color: var(--el-button-bg-color);
  --el-button-hover-bg-color: color-mix(in srgb, var(--actionButtonColor) 90%, black);
  --el-button-hover-border-color: var(--el-button-hover-bg-color);
  --el-button-active-bg-color: color-mix(in srgb, var(--actionButtonColor) 80%, black);
  --el-button-active-border-color: var(--el-button-active-bg-color);
  --el-button-disabled-bg-color: color-mix(in srgb, var(--actionButtonColor) 45%, white);
  --el-button-disabled-border-color: var(--el-button-disabled-bg-color);
  --actionButtonRing: color-mix(in srgb, var(--actionButtonColor) 30%, transparent);
  max-width: 100%;
  min-width: 0;
  min-height: 36px;
  height: auto;
  border-radius: 6px;
  font-weight: 650;
  line-height: 1.25;
  white-space: normal;
  overflow-wrap: anywhere;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    transform 150ms ease;
}
.appActionButton.el-button--small {
  min-height: 28px;
  padding-inline: 9px;
}
.appActionButton.el-button--large {
  min-height: 42px;
}
.appActionButton.el-button.is-plain[data-tone='primary'] {
  --el-button-text-color: var(--actionButtonColor);
  --el-button-bg-color: color-mix(in srgb, var(--actionButtonColor) 8%, white);
  --el-button-border-color: color-mix(in srgb, var(--actionButtonColor) 24%, white);
  --el-button-hover-text-color: var(--actionButtonColor);
  --el-button-hover-bg-color: color-mix(in srgb, var(--actionButtonColor) 13%, white);
  --el-button-hover-border-color: color-mix(in srgb, var(--actionButtonColor) 38%, white);
  --el-button-active-text-color: var(--actionButtonColor);
  --el-button-active-bg-color: color-mix(in srgb, var(--actionButtonColor) 18%, white);
  --el-button-active-border-color: var(--el-button-hover-border-color);
  --el-button-disabled-bg-color: var(--el-button-bg-color);
  --el-button-disabled-border-color: var(--el-button-border-color);
}
.appActionButton[data-tone='warning'] {
  --actionButtonColor: #9a3412;
}
.appActionButton[data-tone='success'] {
  --actionButtonColor: #157044;
}
.appActionButton[data-tone='danger'] {
  --actionButtonColor: #b42318;
}
.appActionButton.isStretched {
  width: 100%;
}
.appActionButton:enabled:not(.is-loading):active {
  transform: translateY(1px);
}
.appActionButton:focus-visible {
  outline: 2px solid var(--actionButtonColor);
  outline-offset: 3px;
}
.appActionButton.isHighlighted:enabled:not(.is-loading) {
  box-shadow: 0 0 0 3px var(--actionButtonRing);
  animation: action-button-highlight 1s ease-out 2;
}
@keyframes action-button-highlight {
  from {
    box-shadow: 0 0 0 0 var(--actionButtonRing);
  }
  to {
    box-shadow: 0 0 0 4px var(--actionButtonRing);
  }
}
@media (prefers-reduced-motion: reduce) {
  .appActionButton.el-button {
    transition: none;
  }
  .appActionButton.isHighlighted:enabled:not(.is-loading) {
    animation: none;
  }
  .appActionButton:enabled:not(.is-loading):active {
    transform: none;
  }
}
</style>
