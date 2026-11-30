<script setup>
// 通用模态对话框：源自 tauri-spike 的同名组件，移动端仅做小屏 / 触摸适配。
// 复用项目 CSS 变量以跟随明暗主题，并由 dialogHost.js 独立挂载/卸载。
// props / 返回结构与 Electron BrowserWindow HTML 弹窗保持一致：
//   emit('resolve', { action: <button id>, value: { [field.name]: string } | null })
import { reactive, onMounted, nextTick } from 'vue'
import { createFieldValues, buildResult } from '../api/dialogModel.js'

const props = defineProps({
  title: { type: String, default: '' },
  fields: { type: Array, default: () => [] },
  buttons: { type: Array, default: () => [] }
})
const emit = defineEmits(['resolve'])

const values = reactive(createFieldValues(props.fields))

let firstInput = null
function setInputRef(el) {
  if (el && !firstInput) firstInput = el
}

function finish(action) {
  emit('resolve', buildResult(action, values))
}

function onOverlayDismiss(e) {
  if (e.target === e.currentTarget) finish('cancel')
}

onMounted(async () => {
  await nextTick()
  if (!firstInput) return
  firstInput.focus()
  try {
    firstInput.select?.()
  } catch {
    // number 等类型不支持 select()
  }
})
</script>

<template>
  <div class="td-overlay" @mousedown="onOverlayDismiss" @touchstart="onOverlayDismiss">
    <div class="td-box" role="dialog" aria-modal="true">
      <div v-if="title" class="td-title">{{ title }}</div>

      <template v-for="(f, i) in fields" :key="i">
        <div v-if="f.type === 'message'" class="td-message">{{ f.value }}</div>
        <template v-else>
          <label v-if="f.label" class="td-label" :for="`td-${i}`">{{ f.label }}</label>
          <input
            :id="`td-${i}`"
            :ref="setInputRef"
            v-model="values[f.name || 'field']"
            class="td-input"
            :type="f.type || 'text'"
            :placeholder="f.placeholder"
            :min="f.min"
            :max="f.max"
          />
        </template>
      </template>

      <div class="td-buttons">
        <button
          v-for="b in buttons"
          :key="b.id"
          type="button"
          :class="b.id === 'cancel' ? 'td-btn td-btn-cancel' : 'td-btn td-btn-primary'"
          @click="finish(b.id)"
        >
          {{ b.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.td-overlay {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}
.td-box {
  /* 小屏适配：不再固定 320px 最小宽度，可用宽度减去左右留白 */
  width: min(360px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  max-height: min(80vh, 560px);
  overflow-y: auto;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-primary);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
  font-size: 13px;
}
.td-title {
  margin-bottom: 14px;
  font-size: 14px;
  font-weight: 600;
}
.td-message {
  margin-bottom: 14px;
  color: var(--text-primary);
}
.td-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}
.td-input {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 12px;
  /* 触摸目标 >= 44px；16px 字号避免 iOS WebView 聚焦时自动缩放 */
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text-primary);
  font-size: 16px;
  outline: none;
}
.td-input:focus {
  border-color: var(--accent);
}
.td-buttons {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
.td-btn {
  /* 触摸目标 >= 40px，窄屏上等宽排列便于点按 */
  min-height: 40px;
  flex: 1 1 96px;
  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}
.td-btn-cancel {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
}
.td-btn-cancel:hover {
  background: var(--surface-2);
}
.td-btn-primary {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: #fff;
}
.td-btn-primary:hover {
  opacity: 0.9;
}
</style>
