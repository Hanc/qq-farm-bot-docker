<script setup lang="ts">
import { NButton } from 'naive-ui/es/button'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { formatCount, useRanchActions, useRanchLoader } from '@/components/ranch/ranch-shared'
import RanchGate from '@/components/ranch/RanchGate.vue'
import { useRanchStore } from '@/stores/ranch'

const { state, loading } = storeToRefs(useRanchStore())
const { refresh } = useRanchLoader('illustrated')
const { disabled, request } = useRanchActions()

const book = computed<any>(() => state.value?.book || null)
const shiny = computed<any>(() => book.value?.shiny || null)
const animals = computed<any[]>(() => shiny.value?.animals || [])
const collectedCount = computed(() => animals.value.filter(animal => animal.hasShine).length)
const progressPercent = computed(() => {
  const next = Number(shiny.value?.nextProgress) || 0
  const current = Number(shiny.value?.totalProgress) || 0
  return next > 0 ? Math.min(100, Math.max(0, current / next * 100)) : 100
})

const DOT_CLASS: Record<number, string> = {
  1: 'bg-amber-400', 2: 'bg-purple-500', 3: 'bg-sky-500', 4: 'bg-gray-200', 5: 'bg-gray-800',
}

function claim() {
  void request('claimIllustrated', { kind: 'shiny' })
}
function colorTone(color: any) {
  return color.collected ? `${color.colorName} ${color.tierName}（${formatCount(color.score)}）` : '未获得'
}
</script>

<template>
  <RanchGate @retry="refresh">
    <div class="personal-panel">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <span class="inline-grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-50 text-xl text-amber-600 dark:bg-amber-900/30 dark:text-amber-300">
            <span class="i-carbon-star" />
          </span>
          <div class="min-w-0">
            <div class="text-base text-gray-900 font-semibold dark:text-gray-100">
              闪耀图鉴
            </div>
            <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              已收集 {{ collectedCount }} / {{ animals.length }} 种闪耀动物 · 当前等级 Lv.{{ shiny?.currentLevel ?? 0 }}
            </div>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <NButton v-if="shiny?.canClaim" type="primary" :disabled="disabled" @click="claim">
            领取奖励
          </NButton>
          <NButton circle quaternary size="small" title="刷新闪耀图鉴" aria-label="刷新闪耀图鉴" :loading="loading" @click="refresh">
            <template #icon>
              <span class="i-carbon-renew" />
            </template>
          </NButton>
        </div>
      </div>

      <div v-if="!shiny" class="border border-gray-200 rounded-lg border-dashed px-6 py-10 text-center text-sm text-gray-500 dark:border-gray-700">
        暂无闪耀图鉴数据。
      </div>

      <template v-else>
        <div class="rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div class="flex flex-wrap items-end justify-between gap-2 text-sm">
            <span class="font-semibold text-gray-900 dark:text-gray-100">图鉴进度</span>
            <span class="tabular-nums text-gray-500 dark:text-gray-400">
              {{ formatCount(shiny.totalProgress) }} / {{ shiny.nextProgress ? formatCount(shiny.nextProgress) : '—' }}
            </span>
          </div>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
            <div class="h-full rounded-full bg-amber-400 transition-all" :style="{ width: `${progressPercent}%` }" />
          </div>
          <div v-if="shiny.buffs?.length || shiny.nextBuff" class="mt-3 flex flex-wrap gap-2 text-xs">
            <span v-for="buff in shiny.buffs" :key="buff.attrId" class="rounded-full bg-emerald-50 px-2 py-1 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
              {{ buff.name }} +{{ buff.percent }}%
            </span>
            <span v-if="shiny.nextBuff" class="rounded-full bg-gray-100 px-2 py-1 text-gray-500 dark:bg-gray-700 dark:text-gray-300">
              下一档：{{ shiny.nextBuff.name }} +{{ shiny.nextBuff.percent }}%
            </span>
          </div>
          <div v-if="shiny.canClaim && shiny.rewards?.length" class="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span>可领取</span>
            <span v-for="reward in shiny.rewards" :key="reward.id" class="rounded bg-amber-50 px-2 py-1 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
              {{ reward.name }} ×{{ formatCount(reward.count) }}
            </span>
          </div>
        </div>

        <div v-if="animals.length === 0" class="border border-gray-200 rounded-lg border-dashed px-6 py-8 text-center text-sm text-gray-500 dark:border-gray-700">
          还没有闪耀变异记录，先去动物培育所培育闪耀幼崽吧。
        </div>
        <div v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <article v-for="entry in animals" :key="entry.id" class="rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <div class="flex items-center gap-3">
              <img v-if="entry.image" :src="entry.image" :alt="entry.name" class="h-14 w-14 shrink-0 object-contain">
              <div class="min-w-0">
                <h3 class="truncate text-base text-gray-900 font-semibold dark:text-gray-100">
                  {{ entry.name }}
                  <small v-if="entry.layer" class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-500 dark:bg-gray-700 dark:text-gray-300">{{ entry.layer }}品</small>
                  <span v-if="entry.isNew" class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-700">新</span>
                </h3>
                <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  已点亮 {{ entry.collectedColors }} / 5 个色系
                </div>
              </div>
            </div>
            <div class="mt-3 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
              <div v-for="color in entry.colors" :key="color.colorId" class="flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
                <span class="h-2 w-2 shrink-0 rounded-full" :class="[color.collected ? DOT_CLASS[color.colorId] : 'bg-gray-200 dark:bg-gray-600']" />
                <span>{{ colorTone(color) }}</span>
              </div>
            </div>
          </article>
        </div>

        <p class="text-xs text-gray-500 dark:text-gray-400">
          每个色系按达到过的最高成色档位计分；闪耀图鉴达到对应积分可领取奖励。
        </p>
      </template>
    </div>
  </RanchGate>
</template>
