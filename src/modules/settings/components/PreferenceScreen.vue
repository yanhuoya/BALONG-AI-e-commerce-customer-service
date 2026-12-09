<script setup lang="ts">
import { useEngineShop } from '../../../shared/state/engine'
import ReplyPacingSettings from './AnswerCadencePreference.vue'
const runtime = useEngineShop()
</script>
<template><ReplyPacingSettings :store-id="runtime.selectedStoreId" /></template>
