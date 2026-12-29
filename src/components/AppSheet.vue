<script setup lang="ts">
import { ref, useId } from 'vue'
import { IconButton, useFocusTrap } from 'vuiii'

/**
 * The app's dialog: a bottom sheet on a phone, where the thumb is; from `sm`
 * up a centred dialog. Painted like a piece of the app (the brand gradient,
 * `on-brand` tokens) and rising from the bottom edge over a fading scrim — the
 * `sheet` transition in style.css.
 *
 * The parent mounts it with `v-if` and unmounts it on `close`. Unmounting
 * straight away would cut the leave animation off, so the sheet hides itself
 * first and reports `close` only once it is gone. Content closes it the same
 * way, through the `close` slot prop.
 */
const props = withDefaults(
  defineProps<{
    title: string
    /** A line under the title. */
    subtitle?: string
    /** Width cap of the centred dialog, as a Tailwind class. */
    width?: string
    /** Where focus starts; the panel itself when not given. */
    initialFocus?: (panel: HTMLElement) => HTMLElement | null
  }>(),
  { subtitle: undefined, width: 'max-w-lg', initialFocus: undefined },
)

const emit = defineEmits<{ close: [] }>()

const titleId = useId()
const panel = ref<HTMLElement>()
const shown = ref(true)

function hide(): void {
  shown.value = false
}

useFocusTrap(panel, {
  initialFocus: () => (panel.value ? (props.initialFocus?.(panel.value) ?? panel.value) : undefined),
})
</script>

<template>
  <Teleport to="body">
    <Transition name="sheet" appear :duration="260" @after-leave="emit('close')">
      <div v-if="shown" class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
        <div
          class="sheet-backdrop absolute inset-0 bg-(--vuiii-dialog-backdropBgColor) backdrop-blur-sm"
          @click="hide()"
        />

        <div
          ref="panel"
          class="sheet-panel on-brand sheet-brand relative flex max-h-[90vh] w-full flex-col gap-4 overflow-y-auto rounded-t-3xl px-6 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] focus:outline-none sm:rounded-3xl sm:pb-6"
          :class="props.width"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          tabindex="-1"
          @keydown.esc="hide()"
        >
          <header class="flex items-start justify-between gap-3">
            <div>
              <h2 :id="titleId" class="title-dialog">{{ props.title }}</h2>
              <p v-if="props.subtitle" class="text-sm text-ink-500">{{ props.subtitle }}</p>
            </div>

            <IconButton
              icon="close"
              size="large"
              variant="text"
              class="-mt-2 -mr-2 min-h-[48px] min-w-[48px] shrink-0"
              aria-label="Close"
              @click="hide()"
            />
          </header>

          <slot :close="hide" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
