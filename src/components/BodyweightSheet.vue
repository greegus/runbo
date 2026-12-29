<script setup lang="ts">
import AppSheet from '@/components/AppSheet.vue'
import BodyweightQuickAdd from '@/components/BodyweightQuickAdd.vue'
import type { BodyweightEntry } from '@/types'

/**
 * Today's weigh-in, in the app's sheet. Focus starts in the field: the sheet
 * exists to take one number.
 *
 * It closes on the store's echo of the save (`saved`), not on the write's
 * promise: Firestore resolves that only once the server answers, so offline
 * the sheet would never close although the weight is already kept.
 */
defineProps<{
  todayIso: string
  unit: 'kg' | 'lb'
  entry?: BodyweightEntry | undefined
  busy?: boolean
  error?: string | null
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { date: string; weight: number }]
}>()
</script>

<template>
  <AppSheet
    title="Today's bodyweight"
    width="max-w-sm"
    :initial-focus="(panel) => panel.querySelector('input')"
    @close="emit('close')"
  >
    <template #default="{ close }">
      <BodyweightQuickAdd
        :today-iso="todayIso"
        :unit="unit"
        :entry="entry"
        :busy="busy"
        :error="error"
        @submit="emit('submit', $event)"
        @saved="close()"
      />
    </template>
  </AppSheet>
</template>
