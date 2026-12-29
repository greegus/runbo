<script setup lang="ts">
import { Icon } from 'vuiii'

/**
 * A row on a page that opens a sheet ("Train something else today", "Log
 * bodyweight"): an icon, a label, an optional value at the end, and the
 * chevron that says it leads somewhere. `click` falls through to the button.
 */
defineProps<{
  icon: string
  label: string
}>()
</script>

<template>
  <button
    type="button"
    class="flex min-h-[56px] w-full items-center gap-3 rounded-lg bg-surface px-4 text-left"
    aria-haspopup="dialog"
  >
    <Icon :name="icon" class="shrink-0 text-ink-900" aria-hidden="true" />
    <span class="flex-1 text-base font-semibold text-ink-900">{{ label }}</span>
    <slot />
    <Icon name="chevron-right" class="shrink-0 text-ink-900" aria-hidden="true" />
  </button>
</template>
