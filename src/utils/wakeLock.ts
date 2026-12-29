import { onBeforeUnmount, onMounted, watch } from 'vue'

/**
 * Keeps the screen on while `active()` holds, so a rest timer counts down and
 * chimes instead of being frozen by the phone dimming itself between sets.
 *
 * Two things the Screen Wake Lock API does on its own that this has to undo:
 * - the browser drops the lock whenever the page is hidden (app switch, manual
 *   lock), so it is requested again each time the page comes back;
 * - support is uneven (iOS standalone PWAs only from 18.4) and a request can be
 *   refused (low battery), so every failure is swallowed: a dimming screen is
 *   the old behaviour, never an error worth surfacing.
 *
 * A screen locked by hand stays locked; waking a locked phone takes a
 * notification, which the web cannot schedule.
 */
export function useWakeLock(active: () => boolean): void {
  let sentinel: WakeLockSentinel | null = null
  let wanted = false

  async function acquire(): Promise<void> {
    if (sentinel !== null || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return
    try {
      const lock = await navigator.wakeLock.request('screen')
      // Released or unmounted while the request was in flight.
      if (!wanted) {
        void lock.release().catch(() => {})
        return
      }
      sentinel = lock
      lock.addEventListener('release', () => {
        if (sentinel === lock) sentinel = null
      })
    } catch {
      // Refused or unsupported: the screen dims as it always did.
    }
  }

  function release(): void {
    const lock = sentinel
    sentinel = null
    if (lock) void lock.release().catch(() => {})
  }

  function sync(): void {
    wanted = active()
    if (wanted) void acquire()
    else release()
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible' && wanted) void acquire()
  }

  watch(active, sync, { immediate: true })

  onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    wanted = false
    release()
  })
}
