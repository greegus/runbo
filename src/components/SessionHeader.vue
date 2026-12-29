<script setup lang="ts">
import { Icon, IconButton } from 'vuiii'

/**
 * The header of a session screen, laid out like the Today card so a workout
 * reads the same on the way in as it did on Today: its icon, its name
 * ("Run · easy 66 min", "Strength · # DAY 4") and one line under it, a
 * "Logged" mark once it is done, and the way back.
 */
defineProps<{
  icon: string
  title: string
  subtitle?: string | null
  done?: boolean
}>()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <header class="flex items-start gap-3 px-4 pt-4">
    <!-- The Today card's icon size, so the two line up. -->
    <Icon
      :name="icon"
      size="large"
      class="shrink-0 text-accent-600 [--vuiii-icon-size--large:1.9375rem]"
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <div class="relative">
        <h1 class="title-section">{{ title }}</h1>
        <!-- A stamp across the foot of the title, not a line of its own: the
             paper black on purpose, since the brand scope turns ink white. -->
        <span
          v-if="done"
          class="absolute bottom-0 left-0 flex translate-y-1/3 rotate-6 items-center gap-1 rounded-md bg-(--paper-ink-900) px-2 py-0.5 text-sm font-bold tracking-wide text-white uppercase shadow-lg"
        >
          <Icon name="check" aria-hidden="true" />
          Logged
        </span>
      </div>
      <p v-if="subtitle" class="text-base leading-snug font-medium tabular-nums text-ink-700">{{ subtitle }}</p>
    </div>
    <!-- The way out mid-session: the bottom nav is hidden on session screens.
         `self-start` because vuiii centres its buttons with align-self, which
         beats the header's items-start. -->
    <IconButton
      icon="close"
      variant="text"
      size="large"
      class="-mt-2 -mr-2 min-h-[48px] min-w-[48px] shrink-0 self-start"
      aria-label="Back to Today"
      @click="emit('close')"
    />
  </header>
</template>
