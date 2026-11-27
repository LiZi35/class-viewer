/**
 * 课程编辑对话框的打开状态。周课表、课程列表等多处都可以打开同一个对话框。
 */
import { ref } from 'vue'
import type { Lesson, LessonInput, Weekday } from '@shared/types'
import { PRESET_COLORS } from '@shared/defaults'

const visible = ref(false)
const draft = ref<LessonInput>(emptyDraft(1))

function emptyDraft(weekday: Weekday): LessonInput {
  return {
    name: '',
    teacher: '',
    room: '',
    weekday,
    start: '',
    end: '',
    color: PRESET_COLORS[0],
    note: ''
  }
}

export function useLessonEditor(): {
  visible: typeof visible
  draft: typeof draft
  openCreate: (weekday?: Weekday, preset?: Partial<LessonInput>) => void
  openEdit: (lesson: Lesson) => void
} {
  return {
    visible,
    draft,
    openCreate(weekday = 1, preset = {}) {
      draft.value = { ...emptyDraft(weekday), ...preset }
      visible.value = true
    },
    openEdit(lesson) {
      draft.value = { ...lesson }
      visible.value = true
    }
  }
}
