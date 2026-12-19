/**
 * 时间表节次编辑：确认时间输入使用精确到分钟的时间选择器（HH:mm），
 * 不再使用按 5 分钟步进的旧下拉选择器。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElTimePicker, ElTimeSelect } from 'element-plus'
import type { TimeSlot } from '@shared/types'
import { useScheduleStore } from '@renderer/stores/schedule'
import TimeSlotDialog from '@renderer/components/schedule/TimeSlotDialog.vue'

const SLOT: TimeSlot = { id: 'slot-1', name: '第 1 节', start: '08:07', end: '08:52' }

describe('TimeSlotDialog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useScheduleStore().hydrate({
      semesterStart: null,
      timeSlots: [SLOT],
      courses: [],
      lessons: []
    })
  })

  it('节次时间使用精确到分钟的时间选择器', async () => {
    const wrapper = mount(TimeSlotDialog, {
      props: { modelValue: false, timeSlot: SLOT },
      global: {
        plugins: [ElementPlus],
        stubs: { teleport: true }
      }
    })
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const pickers = wrapper.findAllComponents(ElTimePicker)
    expect(pickers).toHaveLength(2)
    expect(wrapper.findComponent(ElTimeSelect).exists()).toBe(false)
    expect(pickers.map((picker) => picker.props('modelValue'))).toEqual(['08:07', '08:52'])
    expect(pickers.map((picker) => picker.props('format'))).toEqual(['HH:mm', 'HH:mm'])
    expect(pickers.map((picker) => picker.props('valueFormat'))).toEqual(['HH:mm', 'HH:mm'])
    wrapper.unmount()
  })
})
