/**
 * 课程时间冲突检测（纯函数，不依赖 zod，挂件窗口也会用到）。
 */
import { WEEKDAY_LABELS, type Lesson, type LessonConflict } from './types'
import { timeToMinutes } from './time'

/**
 * 半开区间 [start, end) 是否重叠。
 * 一节课的结束时间等于下一节的开始时间（连堂）不算冲突。
 */
export function isOverlapping(
  a: Pick<Lesson, 'weekday' | 'start' | 'end'>,
  b: Pick<Lesson, 'weekday' | 'start' | 'end'>
): boolean {
  if (a.weekday !== b.weekday) return false
  return (
    timeToMinutes(a.start) < timeToMinutes(b.end) && timeToMinutes(b.start) < timeToMinutes(a.end)
  )
}

/** 查找与候选课程冲突的已有课程（编辑时排除自身） */
export function findConflictsFor(
  candidate: Pick<Lesson, 'weekday' | 'start' | 'end'> & { id?: string },
  lessons: readonly Lesson[]
): Lesson[] {
  return lessons.filter((l) => l.id !== candidate.id && isOverlapping(candidate, l))
}

/** 找出整张课表中所有相互冲突的课程对 */
export function findAllConflicts(lessons: readonly Lesson[]): LessonConflict[] {
  const conflicts: LessonConflict[] = []
  for (let i = 0; i < lessons.length; i++) {
    for (let j = i + 1; j < lessons.length; j++) {
      if (isOverlapping(lessons[i], lessons[j])) conflicts.push({ a: lessons[i], b: lessons[j] })
    }
  }
  return conflicts
}

export function describeConflicts(conflicts: readonly LessonConflict[], max = 3): string {
  const text = conflicts
    .slice(0, max)
    .map(
      ({ a, b }) =>
        `${WEEKDAY_LABELS[a.weekday]} ${a.name}(${a.start}-${a.end}) 与 ${b.name}(${b.start}-${b.end})`
    )
    .join('；')
  return conflicts.length > max ? `${text} 等 ${conflicts.length} 处` : text
}
