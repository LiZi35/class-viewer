/**
 * 作业白板“页”的组织：每个科目一页（另有通用白板与已删除课程的残留页）。
 * 右半屏白板与管理窗口共用这套逻辑；只改内存，内容变化后由使用方统一保存。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type { WhiteboardBoard } from '@shared/types'
import { GENERAL_BOARD_KEY, GENERAL_BOARD_NAME, ensureBoard, findBoard } from '@shared/whiteboard'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useWhiteboardStore } from '@renderer/stores/whiteboard'

export interface HomeworkPage {
  /** 页面标识：通用白板为 general，其余为课程 id */
  key: string
  courseId: string | null
  name: string
  /** 课程颜色；通用白板与已删除课程为 null */
  color: string | null
  /** 课程已被删除，但白板内容仍保留 */
  orphan: boolean
  board: WhiteboardBoard | null
}

export interface HomeworkBoards {
  pages: ComputedRef<HomeworkPage[]>
  activePage: ComputedRef<HomeworkPage | null>
  activeBoard: ComputedRef<WhiteboardBoard | null>
  activeKey: Ref<string>
  activeIndex: ComputedRef<number>
  select: (key: string | null) => void
  selectCourse: (courseId: string | null) => void
  ensureActiveBoard: () => WhiteboardBoard | null
  step: (delta: number) => void
}

export function useHomeworkBoards(): HomeworkBoards {
  const schedule = useScheduleStore()
  const whiteboard = useWhiteboardStore()
  const activeKey = ref<string>(GENERAL_BOARD_KEY)

  const pages = computed<HomeworkPage[]>((): HomeworkPage[] => {
    const boardOf = (courseId: string | null): WhiteboardBoard | null =>
      findBoard(whiteboard.data, courseId) ?? null
    const list: HomeworkPage[] = [
      {
        key: GENERAL_BOARD_KEY,
        courseId: null,
        name: GENERAL_BOARD_NAME,
        color: null,
        orphan: false,
        board: boardOf(null)
      }
    ]
    const courseIds = new Set(schedule.courses.map((course) => course.id))
    for (const course of [...schedule.courses].sort((a, b) =>
      a.name.localeCompare(b.name, 'zh-Hans-CN')
    )) {
      list.push({
        key: course.id,
        courseId: course.id,
        name: course.name,
        color: course.color,
        orphan: false,
        board: boardOf(course.id)
      })
    }
    // 课程被删除后，白板内容仍然保留，放在最后以便查看或清理
    for (const board of whiteboard.data.boards) {
      if (board.courseId && !courseIds.has(board.courseId)) {
        list.push({
          key: board.courseId,
          courseId: board.courseId,
          name: board.courseName,
          color: null,
          orphan: true,
          board
        })
      }
    }
    return list
  })

  const activePage = computed<HomeworkPage | null>(
    () => pages.value.find((page) => page.key === activeKey.value) ?? pages.value[0] ?? null
  )
  const activeBoard = computed<WhiteboardBoard | null>(() => activePage.value?.board ?? null)
  const activeIndex = computed(() =>
    Math.max(
      0,
      pages.value.findIndex((page) => page.key === activeKey.value)
    )
  )

  /** 选中某一页；找不到时回落到通用白板 */
  function select(key: string | null): void {
    const target = key ?? GENERAL_BOARD_KEY
    activeKey.value = pages.value.some((page) => page.key === target) ? target : GENERAL_BOARD_KEY
  }

  /** 选中某个科目的页；课程已删除但有白板内容时也能打开 */
  function selectCourse(courseId: string | null): void {
    if (courseId === null) return
    const page = pages.value.find((item) => item.courseId === courseId)
    if (page) {
      activeKey.value = page.key
      return
    }
    // 还没有这一页（课程存在但从未写过）：先切到空页，内容变化时再落盘
    activeKey.value = pages.value.some((item) => item.key === courseId)
      ? courseId
      : GENERAL_BOARD_KEY
  }

  /** 当前页的白板对象；首次书写 / 识别时才创建，避免产生空数据 */
  function ensureActiveBoard(): WhiteboardBoard | null {
    const page = activePage.value
    if (!page) return null
    const board = ensureBoard(whiteboard.data, page.courseId, page.name)
    activeKey.value = board.courseId ?? GENERAL_BOARD_KEY
    return board
  }

  /** 上一页 / 下一页（供白板的翻页按钮与键盘使用） */
  function step(delta: number): void {
    const list = pages.value
    if (!list.length) return
    const index = Math.min(Math.max(activeIndex.value + delta, 0), list.length - 1)
    activeKey.value = list[index].key
  }

  return {
    pages,
    activePage,
    activeBoard,
    activeKey,
    activeIndex,
    select,
    selectCourse,
    ensureActiveBoard,
    step
  }
}
