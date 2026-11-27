# class-viewer

由 Claude Opus 5.5 与 Deepseek V4.1 Flash 1017 协同制作

常驻在屏幕顶部的中学教室课程表桌面小挂件。白底黑字、简约的一栏布局：左侧是时钟与教学周，
中间一栏列出当天全部课程（已上完的变灰，正在上的课反白并显示进度，下一节加边框），右侧是剩余时间 / 距上课倒计时与下一节提示。
适合在教室电脑播放课件、投影上课时随时查看。另带纯手写作业白板：每门课程各有一块独立画布，
在课程编辑中开启“自动展开白板”后，该课程开始时自动展开对应课程的白板。

技术栈：Electron 44 · Vue 3（`<script setup>`）· TypeScript · Vite 8（electron-vite）· Element Plus · Pinia · dayjs · zod · electron-store · Vitest

---

## 快速开始

环境要求：Node.js ≥ 22（仓库 `.node-version` 为 26）、pnpm ≥ 10。

```bash
pnpm install        # 安装依赖（postinstall 会下载 Electron，已配置国内镜像）
pnpm dev            # 开发模式（渲染进程热更新）
pnpm test           # 运行单元 / 集成测试
pnpm build          # 类型检查 + 生产构建（输出到 out/）
pnpm start          # 以生产构建预览运行
pnpm package        # 打包当前平台安装包（输出到 dist/）
```

其他脚本：

| 命令                                                 | 说明                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `pnpm package:win` / `package:mac` / `package:linux` | 指定平台打包（Windows NSIS、macOS dmg、Linux AppImage/deb） |
| `pnpm package:dir`                                   | 只生成免安装目录，便于快速验证                              |
| `pnpm typecheck`                                     | 主进程与渲染进程类型检查                                    |
| `pnpm lint` / `pnpm format`                          | ESLint / Prettier                                           |
| `pnpm test:watch`                                    | 测试监听模式                                                |

---

## 使用说明

- **挂件**：启动后出现在主显示器顶部居中，默认始终置顶、不占任务栏。按住卡片任意位置可拖动，位置会被记住。
  默认白底黑字，可在设置中切换为黑底白字；挂件不显示教室（管理窗口中仍可录入，便于导出存档）。
  右侧按钮依次为：冲突提示（有冲突时出现）、作业白板、课程管理、隐藏挂件。
- **恢复入口**：托盘图标（单击切换显示 / 隐藏，右键菜单含课程管理、作业白板、设置、始终置顶、开机启动、重置挂件位置、退出），
  或全局快捷键：
  - `Ctrl+Alt+K` 显示 / 隐藏挂件
  - `Ctrl+Alt+L` 打开课程管理
  - `Ctrl+Alt+B` 打开作业白板

  快捷键被其他程序占用时，设置页会标注“未生效”。

- **课程管理窗口**：按排课流程分成三个标签页：
  - **时间表**：维护每天共用的节次和时间。
  - **课程表**：以时间表为行、星期为列，在格子里选择课程即可排课；清空下拉框移除安排。
  - **课程编辑**：维护课程字典（名称、教师、教室、颜色、备注），并设置“自动展开白板”。
  - 另有**作业白板**、个性化设置、数据管理（JSON 导入导出、载入示例、清空课程表）。
- **作业白板**：只有一块按课程分开的手写画布，支持颜色、粗细、橡皮擦、撤销、清空，内容自动保存。
  白板是独立置顶窗口，也可以在管理窗口中切换不同课程的白板。
  只有在课程编辑中勾选“自动展开白板”的课程才会自动展开；同一节课只会触发一次，手动关闭后不会反复弹出。
- **命令行**：`class-viewer --manager[=slots|week|courses|whiteboard|settings|data]` 直接打开管理窗口；程序已运行时会转交给已运行的实例。
- **再次启动**：程序只允许单实例运行，重复启动会把已隐藏的挂件显示出来。
- **首次启动**会写入一份周一至周五的示例课表，可在“数据管理”中清空或导入自己的课表。

### 导入文件格式

```json
{
  "semesterStart": "2026-09-01",
  "timeSlots": [{ "name": "第 1 节", "start": "08:00", "end": "08:45" }],
  "courses": [
    {
      "name": "数学",
      "teacher": "李老师",
      "room": "301 教室",
      "color": "#4F8EF7",
      "note": "",
      "autoExpandWhiteboard": false
    }
  ],
  "lessons": [
    {
      "name": "数学",
      "teacher": "李老师",
      "room": "301 教室",
      "weekday": 1,
      "start": "08:00",
      "end": "08:45",
      "color": "#4F8EF7",
      "note": ""
    }
  ]
}
```

`weekday` 为 1（周一）~ 7（周日），时间为 24 小时制 `HH:mm`，`id` 与 `timeSlots` / `courses`
均可省略；省略时会根据起止时间与课程名称自动匹配。旧版只有 `lessons` 的文件仍然兼容。
导出文件额外包含 `format`、`version`、`exportedAt` 字段，可直接重新导入。
导入前会校验结构、字段长度、时间先后、节次重叠与课程时间冲突，**任何一项不通过都不会改动现有数据**。
白板内容（按课程保存的手写笔画）保存在本地数据文件中，不包含在课程表导出文件里。

### 数据位置

所有数据保存在本地 JSON 文件（electron-store，原子写入），路径显示在“数据管理”页底部：

- Windows：`%APPDATA%\class-viewer\class-viewer.json`
- macOS：`~/Library/Application Support/class-viewer/class-viewer.json`
- Linux：`~/.config/class-viewer/class-viewer.json`

旧版本（`classroom-timetable`）的数据文件会在首次启动时自动迁移为 `class-viewer.json`，旧版导出的课程表 JSON 也仍然可以导入。

文件损坏时程序仍能启动：非法 JSON 会被重置；结构不合法的课程数据会先备份为 `schedule-corrupted-<时间戳>.json` 再使用空课表；
白板数据校验失败会重置为空白白板；单个设置项非法只回退该项。

---

## 平台支持与降级

| 能力        | Windows                                         | macOS            | Linux X11   | Linux Wayland   |
| ----------- | ----------------------------------------------- | ---------------- | ----------- | --------------- |
| 置顶 / 定位 | ✅（`screen-saver` 层级，可盖住全屏放映的 PPT） | ✅（含全屏空间） | ✅          | ⚠️ 由合成器决定 |
| 托盘        | ✅                                              | ✅               | 视桌面环境  | 视桌面环境      |
| 开机启动    | ✅（仅安装版）                                  | ✅（仅安装版）   | ❌ 手动添加 | ❌ 手动添加     |
| 全局快捷键  | ✅                                              | ✅               | ✅          | 视合成器        |

- **Wayland**：协议不允许应用自行设置窗口位置和置顶，挂件位置由桌面环境决定，程序也不会保存无意义的坐标；设置页会给出说明。
  可以在 KDE“窗口规则”中设置位置与“保持在其他窗口之上”，或以 `CLASS_VIEWER_X11=1` 启动改用 XWayland。
  未默认强制 XWayland 的原因：在部分显卡驱动下 Electron 的 XWayland 窗口无法渲染（开发中实测遇到）。
- **托盘不可用**时挂件自动显示在任务栏，作为恢复入口。
- **开机启动**在开发模式下禁用（否则会把 electron 可执行文件注册为启动项），界面会显示原因。

---

## 项目结构

```text
src/
├── shared/                  # 纯 TypeScript，主进程 / preload / 渲染进程 / 测试共用
│   ├── types.ts             # 领域类型：TimeSlot、Course、Lesson、WhiteboardData…
│   ├── time.ts              # "HH:mm" 解析
│   ├── conflicts.ts         # 时间冲突检测（无依赖，挂件也会用到）
│   ├── structure.ts         # 时间表 / 课程定义 / 课程表归一化与白板自动展开判断
│   ├── whiteboard.ts        # 按课程保存的手写白板：初始化、旧数据迁移、合并
│   ├── validation.ts        # zod 校验：节次、课程、白板、设置、导入文件解析
│   ├── defaults.ts          # 默认设置、示例课表、颜色与作息预设
│   └── ipc.ts               # IPC 通道名与 ElectronApi 类型契约
├── main/                    # Electron 主进程
│   ├── index.ts             # 入口：单实例、窗口、托盘、快捷键、白板自动展开
│   ├── controller.ts        # 应用控制器：所有状态修改的唯一入口，修改后广播
│   ├── ipc.ts               # IPC 注册：来源校验 + zod 参数校验 + IpcResult 包装
│   ├── tray.ts / shortcuts.ts
│   ├── services/            # store（持久化）、scheduleFiles（导入导出）、autoLaunch、platform
│   └── windows/             # widget（挂件）、manager（管理窗口）、whiteboard（作业白板）、bounds、common
├── preload/index.ts         # contextBridge 暴露 window.api（沙箱内运行）
└── renderer/
    ├── widget.html / manager.html / whiteboard.html   # 三个窗口三个入口
    └── src/
        ├── services/scheduleService.ts  # 课程状态计算引擎（纯函数）
        ├── utils/date.ts                # dayjs 配置、教学周、时长格式化
        ├── composables/                 # useClock、useCurrentLesson、useCountdown、useTheme
        ├── stores/                      # Pinia：schedule、whiteboard、settings、sync
        ├── api/                         # window.api 封装（IpcResult → Promise）
        ├── components/widget|schedule/  # 挂件面板、节次 / 课程编辑对话框
        ├── views/                       # WidgetView、ManagerView、TimeSlotsView、ScheduleView、CoursesView、WhiteboardView…
        └── styles/
tests/                       # Vitest
```

### 架构要点

1. **单一数据源**：课程与设置只在主进程（electron-store）中保存。渲染进程的 Pinia store 是同步副本；
   修改通过 IPC 提交，主进程校验、保存后向**所有窗口**广播 `state:changed`，因此在管理窗口改课，挂件立即刷新。
2. **安全**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；preload 只暴露类型化的白名单 API；
   主进程对每个 IPC 调用检查来源窗口，并用 zod 校验参数；禁止页面跳转与新开窗口；CSP 限制脚本来源。
   文件对话框与读写都在主进程完成。
3. **依赖取舍**：拖动使用 CSS `-webkit-app-region`，置顶 / 托盘 / 快捷键 / 开机启动均为 Electron 原生 API，
   不引入额外库。不使用 vue-router（三个窗口是三个 HTML 入口）。
   electron-store 为纯 ESM 包，在 `electron.vite.config.ts` 中让它随主进程一起打包。
   挂件入口不引入 Element Plus 与 zod，保持轻量（约 300 KB）。

---

## 关键业务逻辑

课程状态由 `getScheduleStatus(lessons, now)` 计算（`src/renderer/src/services/scheduleService.ts`），输出六种状态，
同时给出当天时间轴 `timeline`：每节课标记为 `past`（已结束）/ `current`（正在上）/ `next`（今天的下一节）/ `upcoming`（之后），
挂件据此一栏展示整天课程：

| 状态              | 条件                 | 挂件展示                                           |
| ----------------- | -------------------- | -------------------------------------------------- |
| `empty`           | 课表为空             | “还没有课程”+ 添加按钮                             |
| `no-lesson-today` | 今天没有课           | 今日无课程安排、日期、之后最近一节课               |
| `before-class`    | 早于今天第一节开始   | 第一节课信息 + 距上课倒计时                        |
| `in-class`        | `start ≤ now < end`  | 当前课反白（时间、教师、进度）、剩余时间、下一节   |
| `break`           | 两节课之间           | 课间休息 + 下一节课 + 距上课倒计时                 |
| `finished`        | 晚于今天最后一节结束 | 今日课程已结束 + 之后第一节（如“明天 08:00 数学”） |

- **时间表 / 课程表 / 课程编辑**：时间表定义节次与时间；课程编辑定义可选课程；
  课程表的一格由「星期 + 节次 + 课程」组成。`normalizeSchedule` 负责旧数据升级与关联同步：
  修改节次时间或课程名称后，已排好的课程会自动跟随，无需逐条重填。
- **白板自动展开**：主进程每 5 秒检查当前正在进行的课程，只有课程编辑中勾选“自动展开白板”的课程
  才会自动打开对应课程的白板；每节课的“日期 + 课程 id”只触发一次，用户手动关闭后不会在同一节课内反复弹出。
  每门课程的白板内容独立保存，一台电脑上的白板按课程区分，互不覆盖。
- **边界**：采用半开区间 `[start, end)`。当前时刻等于开始时间算正在上课，等于结束时间算已下课；
  连堂课程（上一节结束 = 下一节开始）在该时刻直接切换到下一节。
- **下一节课**：开始时间严格晚于当前时刻的第一节课，最多向后查找 7 天（包含下周同一天），因此每周只有一节课也能找到。
  今天的下一节显示倒计时，之后某天的下一节显示日期与时间（如“下周一 08:00 语文”）。
- **冲突**：时间区间重叠（同一天）视为冲突；连堂不算。表单实时提示，主进程再次校验并拒绝保存，导入时整体拒绝。
  若数据中仍存在冲突，引擎取最早开始的一节，同时挂件显示警告按钮、管理窗口给出提示。
- **时间来源**：`useClock` 每次触发都重新读取 `Date.now()`，定时器对齐整秒；倒计时始终用“目标时间 − 当前真实时间”计算，
  不做递减累计。因此定时器漂移、修改系统时间、跨越零点、休眠唤醒都会在下一秒（唤醒 / 解锁时立即）得到正确结果。
  挂件窗口关闭了后台节流，被遮挡时计时也不会变慢。倒计时向上取整到秒，与时钟显示一致。
- **教学周**：学期开始日期所在周为第 1 周，周一为每周第一天；未配置或尚未开学时不显示。
- **窗口位置**：`resolveWidgetPosition` 在启动、显示器插拔、分辨率 / 缩放变化时检查保存的位置；所在显示器不存在或基本不可见时
  回到主显示器顶部居中，部分超出时拉回工作区。切换尺寸时保持水平中心不变。

---

## 测试

```bash
pnpm test
```

共 7 个测试文件、74 个用例，全部通过：

| 文件                      | 覆盖内容                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scheduleService.test.ts` | 六种状态；当天时间轴各节状态；开始 / 结束时刻边界；连堂切换；跨天与跨周查找下一节；同一时刻不同日期；重叠配置；进度范围                                                               |
| `structure.test.ts`       | 旧数据升级（自动生成时间表与课程定义）；节次修改后课程时间跟随；节次重叠判断；仅配置课程自动展开白板；按日期定位当前课程                                                              |
| `date.test.ts`            | 教学周（含未开学、非法日期）；倒计时格式与向上取整；今天 / 明天 / 下周几                                                                                                              |
| `validation.test.ts`      | 冲突判定（连堂、编辑排除自身）；课程字段校验；设置局部更新校验；导入：原样回导、缺失 / 重复 id、非 JSON、结构错误、格式标记错误、冲突                                                 |
| `bounds.test.ts`          | 默认位置；保留可见位置；超出拉回；显示器移除；分辨率变小；切换尺寸保持居中                                                                                                            |
| `controller.test.ts`      | 新增 / 编辑 / 删除；冲突拒绝且原数据不变；课程表格子排课与课程定义同步；节次重叠拒绝；使用中的节次 / 课程不可删除；白板自动展开只触发一次；白板保存；设置副作用；恢复默认             |
| `widget.test.ts`          | 挂件组件真实渲染：一栏显示全天课程、当前课反白、不显示教室；倒计时随时间推进并在下课时刻切换为课间；课前 / 放学 / 无课 / 空课表；跨越零点；主进程广播后即时更新；显示项开关；冲突警告 |

此外在 Linux（KDE Wayland）上进行了实机验证：生产构建与 `package:dir` 打包产物均可启动；挂件正确显示上课中状态、
进度与倒计时；管理窗口的时间表 / 课程表 / 课程编辑与设置页正常；课程数据在多次重启后保持；单实例与 `--manager` 参数转交正常。
Windows / macOS 的置顶层级、托盘与开机启动依赖系统能力，未在本次开发环境中实机验证；白板自动展开的完整课堂流程建议在实际教室环境中再走一遍。

---

## 许可证

MIT License
