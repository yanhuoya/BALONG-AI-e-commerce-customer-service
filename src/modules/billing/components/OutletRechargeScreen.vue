<script setup lang="ts">
import BillingDashboard from './ChargingDashboard.vue'
</script>
<template>
  <div class="rechargePage">
    <BillingDashboard section="plans" />
  </div>
</template>
<style scoped>
.rechargePage {
  height: 100%;
  overflow: auto;
  font-family: var(--desktopFont);
  background: var(--desktopCanvas);
}
</style>
