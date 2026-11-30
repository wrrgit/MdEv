<template>
  <header class="mobile-header">
    <div class="header-title">
      <span class="app-mark">M</span>
      <div class="title-text">
        <div class="file-name">{{ title }}</div>
        <div class="file-status">{{ dirty ? '有未保存的修改' : statusText }}</div>
      </div>
    </div>
    <div class="header-actions">
      <button class="header-btn save-btn" :disabled="saving" @click="$emit('save')">
        {{ saving ? '保存中' : '保存' }}
      </button>
      <button class="header-btn more-btn" aria-label="更多" @click="$emit('more')">···</button>
    </div>
  </header>
</template>

<script setup>
defineProps({
  title: { type: String, default: 'MdEv' },
  dirty: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  statusText: { type: String, default: '已保存' }
})
defineEmits(['save', 'more'])
</script>
