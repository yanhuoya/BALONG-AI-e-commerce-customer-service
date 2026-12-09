<script setup lang="ts">
import { computed, ref } from 'vue'
import { receptionCenterName } from '@/shared/label'
import { useServices } from '@/shared/contracts/services'
import { AddShopDialog } from '@/modules/shops'
import balongLogo from '@/UI/images/balong-logo.png'

const addingShop = ref(false)
const services = useServices()
const welcome = computed(() => services.workbench.getWelcome())
</script>

<template>
  <section class="storeHome" :aria-label="receptionCenterName" data-v-8cdf7e6d="">
    <div class="homeStage homeStageEmpty" data-v-8cdf7e6d="">
      <div class="homeEmptyGlow" aria-hidden="true" data-v-8cdf7e6d=""></div>
      <div class="homeEmptyGlow homeEmptyGlowRight" aria-hidden="true" data-v-8cdf7e6d=""></div>
      <div class="homeEmptyMain" data-v-8cdf7e6d="">
        <div class="homeEmptyHero" data-v-8cdf7e6d="">
          <h1 data-v-8cdf7e6d="">{{ welcome.title }}</h1>
          <p v-if="welcome.desc" data-v-8cdf7e6d="">{{ welcome.desc }}</p>
          <button
            type="button"
            class="homeAddStoreBtn homeLiftButton"
            data-action="add-shop"
            :class="{ 'is-emphasis': welcome.mode === 'empty' }"
            @click="addingShop = true"
            data-v-8cdf7e6d=""
          >
            <img class="homeAddStoreLogo" :src="balongLogo" alt="" width="26" height="26" />
            {{ welcome.mode === 'empty' ? '立即添加店铺' : '添加店铺' }}
          </button>
        </div>
      </div>
    </div>
  </section>
  <AddShopDialog v-model="addingShop" />
</template>

<style scoped>
.storeHome .homeEmptyMain .homeLiftButton {
  transition:
    transform 160ms ease-out,
    box-shadow 160ms ease-out,
    border-color 160ms ease-out;
}
.homeAddStoreBtn {
  --home-lift-shadow: #2456d83b;
}
.homeAddStoreLogo {
  box-sizing: border-box;
  display: block;
  flex: none;
  padding: 3px;
  border-radius: 50%;
  background: #fff;
  object-fit: contain;
}
@media (hover: hover) {
  .storeHome .homeEmptyMain .homeLiftButton:hover {
    transform: translateY(-3px);
    box-shadow: 0 8px 16px var(--home-lift-shadow);
    filter: none;
  }
  .storeHome .homeEmptyMain .homeAddStoreBtn:hover {
    background: #2b5bef;
  }
}
.storeHome .homeEmptyMain .homeLiftButton:active {
  transform: translateY(0);
  box-shadow: 0 1px 3px var(--home-lift-shadow);
}
@media (prefers-reduced-motion: reduce) {
  .storeHome .homeEmptyMain .homeLiftButton,
  .storeHome .homeEmptyMain .homeLiftButton:is(:hover, :active) {
    transform: none;
    transition: none;
  }
}
</style>
