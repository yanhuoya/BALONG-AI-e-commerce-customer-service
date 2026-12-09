import { computed, ref, type Ref } from 'vue'
import type {
  ExpertiseMerchandiseRecord,
  ExpertiseMerchandiseRecordSheetForm,
} from '../../shared/contracts/expertiseMerchandiseRecord'
import type { buildExpertiseTenant } from './keeperService'

/**
 * The profile dialog owns only product-profile form/view state. Manager remains the
 * lifecycle owner for workspace/store leases, route leave, refresh and the Q&A editor.
 */
export function useExpertiseMerchandiseRecord(options: {
  client: () => Pick<
    ReturnType<typeof buildExpertiseTenant>,
    'productProfile' | 'saveProductProfile'
  >
  storeId: Ref<string>
  refresh(): Promise<void>
  notice: Ref<string>
  error: Ref<string>
}) {
  const profile = ref<ExpertiseMerchandiseRecord>(),
    form = ref<ExpertiseMerchandiseRecordSheetForm>(),
    loading = ref(false),
    saving = ref(false),
    recordFault = ref('')
  let generation = 0,
    baseline = ''
  const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))
  const dirty = computed(() => Boolean(form.value && JSON.stringify(form.value) !== baseline))
  async function close(frameChanged = false) {
    if (saving.value && !frameChanged) return false
    generation++
    profile.value = undefined
    form.value = undefined
    baseline = ''
    recordFault.value = ''
    loading.value = false
    saving.value = false
    return true
  }
  async function open(bindingId: string) {
    if (saving.value) return
    const owner = ++generation,
      shop = options.storeId.value
    loading.value = true
    recordFault.value = ''
    try {
      const next = await options.client().productProfile(shop, bindingId)
      if (owner !== generation || shop !== options.storeId.value) return
      if (next.storeId !== shop || next.binding.id !== bindingId)
        throw Error('商品资料与当前店铺不符，请刷新后重试')
      profile.value = next
      form.value = {
        title: next.title,
        specifications: next.specifications ?? '',
        manualPrice: next.manualPrice,
        notes: next.notes,
        copy: next.copy,
      }
      baseline = JSON.stringify(form.value)
    } catch (cause) {
      if (owner === generation) options.error.value = reason(cause)
    } finally {
      if (owner === generation) loading.value = false
    }
  }
  function refreshSheetForm(next: ExpertiseMerchandiseRecordSheetForm) {
    if (profile.value && !saving.value) form.value = { ...next, title: profile.value.title }
  }
  async function save() {
    if (!profile.value || !form.value || saving.value) return false
    const owner = generation,
      shop = options.storeId.value,
      current = profile.value,
      title = current.title
    saving.value = true
    recordFault.value = ''
    let result: ExpertiseMerchandiseRecord
    try {
      result = await options.client().saveProductProfile({
        storeId: shop,
        bindingId: current.binding.id,
        expectedBindingRevision: current.binding.revision,
        expectedManualSourceId: current.manualSourceId,
        expectedManualSourceRevision: current.manualSourceRevision,
        title,
        specifications: form.value.specifications,
        manualPrice: form.value.manualPrice,
        notes: form.value.notes,
        copy: form.value.copy,
      })
    } catch (cause) {
      if (owner === generation) {
        recordFault.value = reason(cause)
        saving.value = false
      }
      return false
    }
    if (owner !== generation || shop !== options.storeId.value) return false
    // The write is committed. Closing/refreshing is presentation-only and must never be
    // reported as a write failure or leave a re-submittable form.
    profile.value = result
    options.notice.value = '商品资料已保存'
    recordFault.value = ''
    saving.value = false
    await close()
    try {
      await options.refresh()
    } catch (cause) {
      options.error.value = `商品资料已保存，但列表刷新失败：${reason(cause)}`
    }
    return true
  }
  async function prepareLeave() {
    if (saving.value || dirty.value) {
      recordFault.value = saving.value
        ? '正在保存商品资料，请稍候再切换'
        : '商品资料有未保存修改，请先保存或取消'
      return false
    }
    return close()
  }
  function setFault(message: string) {
    recordFault.value = message
  }
  function reset() {
    void close(true)
  }
  return {
    profile,
    form,
    loading,
    saving,
    error: recordFault,
    dirty,
    open,
    close,
    updateForm: refreshSheetForm,
    save,
    prepareLeave,
    setError: setFault,
    reset,
  }
}
