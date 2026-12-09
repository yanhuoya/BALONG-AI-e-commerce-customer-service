<script setup lang="ts">
import type { PlatformMerchandiseParticular } from '../../../shared/contracts/platformMerchandise'
import type {
  MerchandiseTrainingBlock,
  MerchandiseTrainingBlock2,
} from '../../../shared/contracts/expertiseAssembly'

defineProps<{
  detail: PlatformMerchandiseParticular
  sendSections?: MerchandiseTrainingBlock2 | null
  sendDisabled?: boolean
}>()
const emit = defineEmits<{ sendSection: [section: MerchandiseTrainingBlock, enabled: boolean] }>()
const sections = [
  ['basic', '基本信息'],
  ['attributes', '商品属性'],
  ['description', '商品描述'],
  ['services', '服务与承诺'],
  ['shipping', '配送规则'],
] as const
const readStatus = { empty: '明确为空', unavailable: '未取得' } as const

function area(items: string[] | null | undefined) {
  return items == null ? '未采集' : items.length ? items.join('、') : '明确为空'
}

function textValue(value: string | null | undefined) {
  if (value == null) return '未采集'
  return value.trim() ? value : '明确为空'
}
</script>

<template>
  <div class="productRawMetadata" aria-label="商品文字资料">
    <div class="metadataLayout">
      <section
        v-for="[key, label] in sections"
        :key="key"
        class="metadataSection"
        :class="{ metadataSectionWide: key !== 'basic' && key !== 'attributes' }"
      >
        <header class="metadataHeading">
          <h4>{{ label }}</h4>
          <el-switch
            v-if="key === 'services' || key === 'shipping'"
            size="small"
            class="metadata-send-switch"
            :aria-label="label + '发送给 AI'"
            :title="
              '全局规则：对所有店铺和商品生效。关闭后，AI 不接收' +
              label +
              '的原始资料及相关提示词。默认关闭。'
            "
            :model-value="sendSections?.[key] ?? false"
            :disabled="!sendSections || sendDisabled"
            @change="emit('sendSection', key, $event === true)"
          />
          <span
            v-if="
              detail.collectionCoverage?.[key] &&
              detail.collectionCoverage[key].status !== 'captured'
            "
            class="metadataStatus"
          >
            {{ readStatus[detail.collectionCoverage[key].status] }}
          </span>
        </header>
        <p v-if="detail.collectionCoverage?.[key]?.reason" class="metadataReason">
          {{ detail.collectionCoverage[key].reason }}
        </p>
        <dl v-if="key === 'basic'" class="metadataFields">
          <div>
            <dt>商品编号</dt>
            <dd class="metadataProductId">{{ detail.productId }}</dd>
          </div>
          <div>
            <dt>商品标题</dt>
            <dd>{{ detail.title }}</dd>
          </div>
          <div>
            <dt>商品分类</dt>
            <dd>{{ detail.categoryPath?.join(' › ') || '未采集' }}</dd>
          </div>
          <div v-if="detail.merchantCode">
            <dt>商家编码</dt>
            <dd>{{ detail.merchantCode }}</dd>
          </div>
          <div v-if="detail.listingPrice">
            <dt>采集时的商品价格</dt>
            <dd>{{ detail.listingPrice }}</dd>
          </div>
        </dl>
        <template v-else-if="key === 'attributes' || key === 'services'">
          <dl
            v-if="(key === 'attributes' ? detail.attributes : detail.serviceCommitments)?.length"
            class="metadataFields"
            :class="{ metadataFieldsColumns: key === 'services' }"
          >
            <div
              v-for="(item, index) in key === 'attributes'
                ? detail.attributes
                : detail.serviceCommitments"
              :key="index"
            >
              <dt>{{ item.name }}</dt>
              <dd>{{ item.value }}</dd>
            </div>
          </dl>
          <p v-else-if="!detail.collectionCoverage?.[key]" class="metadataReason">
            {{ key === 'attributes' ? '未采集属性条目' : '未采集服务与承诺' }}
          </p>
          <p
            v-else-if="detail.collectionCoverage[key].status === 'captured'"
            class="metadataReason"
          >
            {{ key === 'attributes' ? '暂无属性条目' : '暂无服务与承诺条目' }}
          </p>
        </template>
        <p v-else-if="key === 'description'" class="metadataDescription">
          {{
            detail.description ||
            (detail.collectionCoverage?.description.status === 'empty' ? '明确为空' : '未采集')
          }}
        </p>
        <dl v-else class="metadataShipping">
          <div class="metadataShippingTemplate">
            <dt>运费模板</dt>
            <dd>{{ textValue(detail.shipping?.templateName) }}</dd>
          </div>
          <div class="metadataShippingRow">
            <dt>包邮配送区域</dt>
            <dd>{{ area(detail.shipping?.freeRegions) }}</dd>
          </div>
          <div class="metadataShippingRow">
            <dt>买家付运费区域</dt>
            <dd>
              <ul v-if="detail.shipping?.paidRules?.length" class="metadataPaidRules">
                <li v-for="(rule, index) in detail.shipping.paidRules" :key="index">
                  <strong>{{ area(rule.regions) }}</strong>
                  <p>{{ rule.ruleText }}</p>
                </li>
              </ul>
              <template v-else>
                {{ detail.shipping?.paidRules == null ? '未采集' : '明确为空' }}
              </template>
            </dd>
          </div>
          <div class="metadataShippingRow">
            <dt>不配送区域</dt>
            <dd>{{ area(detail.shipping?.excludedRegions) }}</dd>
          </div>
        </dl>
      </section>
      <section v-if="detail.skus.length" class="metadataSection metadataSectionWide">
        <header class="metadataHeading"><h4>SKU 资料</h4></header>
        <dl class="metadataFields metadataFieldsColumns">
          <div v-for="(sku, index) in detail.skus" :key="sku.skuId || index">
            <dt>{{ sku.specs.map((spec) => spec.value).join(' / ') || sku.skuId || '规格' }}</dt>
            <dd class="metadataSkuValues">
              <span v-if="sku.skuId">SKU {{ sku.skuId }}</span>
              <span v-if="sku.merchantCode">商家编码 {{ sku.merchantCode }}</span>
              <span v-if="sku.barcode">条码 {{ sku.barcode }}</span>
              <span v-if="sku.price">采集价 {{ sku.price }}</span>
              <span v-if="sku.stock != null">采集库存 {{ sku.stock }}</span>
            </dd>
          </div>
        </dl>
      </section>
      <p v-if="detail.capturedAt" class="metadataCaptureTime">
        采集时间
        <time :datetime="new Date(detail.capturedAt).toISOString()">
          {{ new Date(detail.capturedAt).toLocaleString('zh-CN') }}
        </time>
      </p>
    </div>
  </div>
</template>

<style scoped>
.productRawMetadata {
  container-type: inline-size;
  min-width: 0;
  margin-block: 12px;
  color: var(--km-text, #273142);
  line-height: 1.6;
}

.metadataLayout {
  display: grid;
  gap: 12px;
}

@container (min-width: 49rem) {
  .metadataLayout {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.metadataSection {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--kmBorder, #e1e6ee);
  border-radius: 12px;
  background: #fff;
}

.metadataSectionWide,
.metadataCaptureTime {
  grid-column: 1 / -1;
}

.metadataSkuValues {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.metadataHeading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-bottom: 8px;
}

.metadataHeading h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
}

.metadataStatus {
  padding: 0 6px;
  border-radius: 4px;
  color: var(--kmMuted, #526078);
  background: #f2f4f8;
  font-size: 12px;
}

.metadataFields,
.metadataShipping {
  display: grid;
  gap: 0 20px;
  margin: 0;
}

.metadataFieldsColumns {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
}

.metadataFields > div,
.metadataShippingTemplate {
  display: grid;
  grid-template-columns: minmax(0, min(31%, 7em)) minmax(0, 1fr);
  gap: 6px 12px;
  align-items: baseline;
  min-width: 0;
  padding-block: 6px;
  border-top: 1px solid #f0f2f6;
}

.metadataSection dt,
.metadataReason,
.metadataCaptureTime {
  color: var(--kmMuted, #526078);
}

.metadataSection dt,
.metadataSection dd,
.metadataSection p,
.metadataPaidRules strong {
  overflow-wrap: anywhere;
}

.metadataSection dd,
.metadataSection p {
  margin: 0;
  white-space: pre-wrap;
}

.metadataProductId {
  font-variant-numeric: tabular-nums;
}

.metadataSection .metadataDescription {
  line-height: 1.75;
}

.metadataShippingRow {
  display: grid;
  gap: 4px;
  padding-block: 8px;
  border-top: 1px solid #f0f2f6;
}

.metadataPaidRules {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
  gap: 8px;
  padding: 0;
  margin: 2px 0 0;
  list-style: none;
}

.metadataPaidRules li {
  min-width: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #f5f7fb;
}

.metadataPaidRules strong {
  display: block;
  margin-bottom: 2px;
  font-weight: 600;
}

.metadataReason,
.metadataCaptureTime {
  font-size: 12px;
}

.metadataCaptureTime {
  margin: 0 2px;
}
</style>
