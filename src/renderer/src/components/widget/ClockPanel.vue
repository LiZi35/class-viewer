<script setup lang="ts">
import { computed } from 'vue'
import { dayjs } from '@renderer/utils/date'

const props = defineProps<{ now: number; teachingWeek: number | null }>()

const time = computed(() => dayjs(props.now))
</script>

<template>
  <div class="clock">
    <div class="clock-time digits">
      {{ time.format('HH:mm') }}<span class="clock-sec">{{ time.format('ss') }}</span>
    </div>
    <div class="clock-date">
      <span>{{ time.format('M月D日 ddd') }}</span>
      <span v-if="teachingWeek" class="clock-week">第{{ teachingWeek }}周</span>
    </div>
  </div>
</template>

<style scoped>
.clock {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 8.6em;
  padding-right: 0.3em;
}
.clock-time {
  font-size: 2.15em;
  font-weight: 600;
  line-height: 1;
  color: var(--ink);
}
.clock-sec {
  font-size: 0.42em;
  font-weight: 500;
  margin-left: 0.18em;
  color: var(--ink-muted);
}
.clock-date {
  display: flex;
  align-items: center;
  gap: 0.45em;
  margin-top: 0.4em;
  font-size: 0.86em;
  color: var(--ink-soft);
  white-space: nowrap;
}
.clock-week {
  padding: 0 0.4em;
  border: 1px solid var(--hairline);
  border-radius: 0.3em;
  color: var(--ink-soft);
}
</style>
