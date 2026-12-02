import { watch, computed } from 'vue'
import { useEditorStore } from '@/stores/editorStore'

export function useAutoSave() {
  const store = useEditorStore()

  // 保存状态与状态栏共用同一事实源（saved / unsaved / saving / readonly / draft）
  const saveStatus = computed(() => store.saveStatus)
  const mark = (status) => store.setSaveStatus(status)

  let saveTimer = null

  function startAutoSave() {
    watch(
      () => store.activeTab?.content,
      (newContent, oldContent) => {
        if (newContent === oldContent) return
        if (!store.activeTab) return
        // 外部重载触发的内容变化不需要自动保存（内容已与磁盘一致）
        if (store.suppressAutoSave) return
        // 用户关闭自动保存时跳过
        if (!store.settings.autoSaveEnabled) return

        mark('unsaved')

        if (saveTimer) clearTimeout(saveTimer)

        const interval = (store.settings.autoSaveInterval || 3) * 1000
        saveTimer = setTimeout(async () => {
          // 关闭自动保存后，挂起的定时器也不应再写入
          if (!store.settings.autoSaveEnabled) return
          // 自动保存：未命名文档写临时草稿，不弹"另存为"对话框
          await doSave({ silent: true })
        }, interval)
      },
      { deep: true }
    )
  }

  async function doSave({ silent = false } = {}) {
    const tab = store.activeTab
    if (!tab) return { success: false }

    // 大文件截断只读模式：主进程仅读取了前 N MB，禁止保存，避免写回破坏原文件的其余部分
    if (tab.truncated) {
      mark('readonly')
      return { success: false, readonly: true }
    }

    mark('saving')

    if (tab.filePath) {
      store.markAppSave()
      const result = await window.api?.writeFile(tab.filePath, tab.content)
      if (result?.success) {
        store.markAsSaved()
        mark('saved')
        return { success: true }
      } else {
        mark('unsaved')
        return { success: false, error: result?.error }
      }
    }

    // 未命名文档：自动保存静默写入草稿文件
    if (silent) {
      const r = await window.api?.saveDraft(tab.id, tab.content)
      if (r?.success) {
        tab.hasDraft = true
        // 草稿已落盘，清除未保存圆点（关闭时仍按 hasDraft 询问是否保存为正式文件）
        tab.isDirty = false
      }
      mark(r?.success ? 'draft' : 'unsaved')
      return { success: !!r?.success, draft: true }
    }

    // 显式保存：弹窗确认路径与文件名
    const filePath = await window.api?.saveFileDialog(tab.fileName)
    if (filePath) {
      store.markAppSave()
      const result = await window.api?.writeFile(filePath, tab.content)
      if (result?.success) {
        tab.filePath = filePath
        const name = filePath.split(/[\\/]/).pop()
        tab.fileName = name
        store.markAsSaved()
        mark('saved')
        store.addRecentFile(filePath)
        await window.api?.deleteDraft(tab.id)
        tab.hasDraft = false
        return { success: true }
      }
    }
    mark('unsaved')
    return { success: false }
  }

  async function saveNow() {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    return await doSave()
  }

  async function saveAs() {
    const tab = store.activeTab
    if (!tab) return

    const filePath = await window.api?.saveFileDialog(tab.fileName)
    if (filePath) {
      store.markAppSave()
      const result = await window.api?.writeFile(filePath, tab.content)
      if (result?.success) {
        tab.filePath = filePath
        const fileName = filePath.split(/[\\/]/).pop()
        tab.fileName = fileName
        store.markAsSaved()
        mark('saved')
        store.addRecentFile(filePath)
        await window.api?.deleteDraft(tab.id)
        tab.hasDraft = false
        return { success: true }
      }
    }
    return { success: false, canceled: true }
  }

  function stopAutoSave() {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
  }

  return {
    saveStatus,
    startAutoSave,
    stopAutoSave,
    saveNow,
    saveAs
  }
}
