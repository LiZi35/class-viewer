<script lang="ts" setup>
function close(): void {
  window.ElectronAPI.close()
}
</script>

<template>
  <button @click="close">close</button>
</template>
