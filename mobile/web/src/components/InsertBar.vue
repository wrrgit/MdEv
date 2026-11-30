<template>
  <div class="insert-bar" role="toolbar" aria-label="插入工具栏">
    <button
      v-for="item in items"
      :key="item.action"
      class="insert-btn"
      :title="item.title"
      @click="runEditorAction(item.action, item.arg)"
    >{{ item.label }}</button>
  </div>
</template>

<script setup>
import { runEditorAction } from '../composables/editorRef'

const items = [
  { action: 'heading', label: 'H1', title: '一级标题', arg: 1 },
  { action: 'list', label: '列表', title: '无序列表' },
  { action: 'task', label: '任务', title: '任务列表' },
  { action: 'quote', label: '引用', title: '引用' },
  { action: 'table', label: '表格', title: '插入表格' },
  { action: 'image', label: '图片', title: '插入图片' },
  { action: 'math', label: '公式', title: '插入公式块' },
  { action: 'hr', label: '分割', title: '插入分割线' }
]
</script>
