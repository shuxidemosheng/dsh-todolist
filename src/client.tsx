/**
 * dsh-todolist 客户端半：自绘浮动"任务清单"卡片（ZCode 计划面板风格）。
 *
 * 架构（刻意不使用右侧栏 tab 系统——openTab 会强制展开整个右侧栏，无法只开浮窗）：
 *
 *   conversation.input.dock 槽位（会话域，运行时提供 useProjection）
 *     └─ TodoBridge（隐形组件，渲染 null）：订阅 'todos' 投影 → 写入模块级 store
 *        ├─ 挂载边界 = 会话界面边界：浮窗只在会话页显示
 *        └─ 会话边界后短窗口内的投影同步视为历史注水（不弹开），之后的才是实时写入
 *
 *   独立 React 根（createRoot 挂到 body 下的容器 div，与槽位渲染树完全分离）
 *     └─ TodoOverlay：position:fixed 浮动卡片，useSyncExternalStore 读 store
 *        ├─ 展开态：完整清单（状态点/划线/优先级徽章/进度计数）
 *        └─ 胶囊态：当前进行中项摘要（ZCode ConversationStatusPanel 的优先级链）
 *
 *   conversation.session.header.actions 槽位
 *     └─ TodoHeaderAction 按钮：开关浮动卡片（面板关闭后的手动入口）
 *
 * 构建约束：产物是懒 CJS 工厂（平台模块表解析 react / react-dom/client），两者必须
 * external；其余一律 inline styles，避免任何平台表之外的模块请求。
 *
 * @module dsh-todolist/client
 */

import { useSyncExternalStore, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode, PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react'
// React 18 起 createRoot 只由 'react-dom/client' 子路径导出，'react-dom' 主入口
// 不再提供。平台模块表（@deepseek-ai/dsh-client-ui-react 的 provides）同时注册了
// 这两个 module id，且该包 immediately 加载，因此这里必须走子路径。
import { createRoot } from 'react-dom/client'
import type { TodoItem } from './types.js'
import { formatTodoChecklist } from './markdown.js'

// —— 客户端 ctx 的最小本地类型 ——
interface ClientCtx {
  slots: {
    inject(slot: string, register: () => void): void
    register(def: { name: string; id?: string; key?: string; order?: number }, component: unknown): () => void
  }
  logger: { warn(...args: unknown[]): void }
  /** 可选：全局 sessions 服务。老版本宿主可能没有，缺失时子代理区块静默关闭。 */
  sessions?: {
    list: { getSnapshot(): any; subscribe(listener: () => void): () => void }
    // 宿主契约（ISessions.refreshProjections）返回 Promise<void>：声明成 Promise
    // 才能接 rejection（void | unknown 的宽类型连 .catch 都调不了）。
    refreshProjections(sessionId: string | number): Promise<unknown>
  }
}

// —— 桥组件在 conversation.input.dock 里的注册条目 id ——
const BRIDGE_ID = 'todo-plus-bridge'
// —— 会话标题栏按钮的注册条目 id ——
const HEADER_ACTION_ID = 'todo-plus-header-action'
// —— 桥组件渲染的零尺寸锚点元素 id（浮窗水平定位参照）——
const ANCHOR_ID = 'dsh-todo-plus-anchor'

/**
 * 子代理条目的展示视图（从宿主 sessions 投影派生，模块内部使用）。
 *
 * 数据源是父会话的 `subagentCatalog` 投影与子会话自己的投影值；插件不自己
 * 维护子代理生命周期，也不发任何 RPC。字段全部是"读模型"，只用于渲染。
 */
interface SubagentView {
  /** 子会话 id，作为 React key 与刷新投影的句柄。 */
  id: string
  /** 展示名：优先子会话 title，其次 catalog label，最后回退完整 id。 */
  label: string
  /** 是否正在运行：子会话的 subagentTiming.active 存在即视为本轮未结束。 */
  running: boolean
  /** 已运行时长（毫秒）：settledMs + 当前回合已进行时间。 */
  durationMs: number
  /** 子代理模式（one-shot / continuable / external / unknown），用于图标与提示。 */
  mode: string
}

// 子代理展示条目：只读快照源，与 todos 一样在 emit() 前后成对更新。
let subagents: readonly SubagentView[] = []
// 当前会话 id：由 TodoBridge 的 sessionId prop 写入，订阅回调据此过滤投影。
let activeSessionId: string | number | undefined
// sessions 服务是否可用（老版本宿主可能没有该服务）：不可用则整块功能静默关闭。
let sessionsService: {
  list: { getSnapshot(): any; subscribe(listener: () => void): () => void }
  refreshProjections(sessionId: string | number): Promise<unknown>
} | null = null

/**
 * 把宿主投影派生为展示视图。
 *
 * subagentCatalog 给出父会话的直接子代理列表（id / mode / label）；
 * 每个子会话的投影值里 subagentTiming.active 表示当前回合尚未 turn/end，
 * settledMs 是已结束回合的累计耗时。external 模式没有本地 session，
 * 只能显示名称，running=false、duration=0。
 */
function deriveSubagents(snapshot: any, sessionId: string | number | undefined): readonly SubagentView[] {
  if (!snapshot || sessionId === undefined) return []
  const values = snapshot?.projectionsBySession?.[String(sessionId)]?.values
  const rawCatalog = values?.subagentCatalog
  // 非数组（意外形状）规范化为空，而不是让下面的 map throw 进 refresh 的 catch、
  // 陈旧列表滞留（红线：能规范化的绝不拒绝）。
  const catalog: readonly any[] = Array.isArray(rawCatalog) ? rawCatalog : []
  const now = Date.now()
  const byId = new Map<string, SubagentView>()
  for (const entry of catalog) {
    const rawId = entry?.id
    // 缺 id 的条目没有刷新投影的句柄，React key 也会退化成空串：直接丢弃；
    // 同 id 重复（宿主 catalog 理论唯一，防御性处理）保末。
    if (rawId === undefined || rawId === null || rawId === '') continue
    const id = String(rawId)
    const child = snapshot?.projectionsBySession?.[id]?.values
    const timing = child?.subagentTiming
    const active = timing?.active
    const running = active !== undefined && active !== null
      && typeof active.since === 'number'
    const settled = typeof timing?.settledMs === 'number' ? timing.settledMs : 0
    const durationMs = running
      ? settled + Math.max(0, now - Number(active.since))
      : settled
    // 展示名优先级：子会话 title → catalog label → 完整 id。宿主的
    // SubagentCatalogEntry 只有 label 没有 name，官方 lineage 的回退是完整 id。
    const label = (typeof child?.title === 'string' && child.title !== '')
      ? child.title
      : (typeof entry?.label === 'string' && entry.label !== '')
        ? entry.label
        : id
    byId.set(id, { id, label, running, durationMs, mode: String(entry?.mode ?? 'unknown') })
  }
  return [...byId.values()]
}

function setSubagents(next: readonly SubagentView[]): void {
  const changed = next.length !== subagents.length
    || next.some((s, i) => {
      const p = subagents[i]
      return p === undefined || s.id !== p.id || s.label !== p.label
        || s.running !== p.running || s.durationMs !== p.durationMs || s.mode !== p.mode
    })
  if (!changed) return
  subagents = next
  emit()
}

/**
 * 用 sessions.list 的当前快照重新派生子代理条目（纯读，失败保持上一帧）。
 * apply 的订阅/秒级 tick 与 TodoBridge 的会话边界 effect 都调它：边界 effect 里
 * 必须在设置 activeSessionId 后立即派生一次——refreshProjections 对已 ready 的
 * 投影 early-return 且不发任何通知，二次进入同一会话不会触发 sessions.list 发射，
 * 只等订阅回调的话子代理行会一直空白到下一个无关事件。
 */
function refreshSubagents(): void {
  if (sessionsService === null) return
  try { setSubagents(deriveSubagents(sessionsService.list.getSnapshot(), activeSessionId)) }
  catch { /* 投影形状与预期不符时保持上一帧，不打断清单 */ }
}

/**
 * 格式化时长：分档递减精度，文案对齐官方 ui-subagent 的 zh locale
 * （`{seconds}秒` / `{minutes}分{ss}秒` / `{hours}小时{mm}分{ss}秒` / `{days}天`·`{days}天{hours}小时`）。
 * 旧版 "1:05"（无单位无秒）不达意；官方天以上的月份/年分档对子代理条目不现实，省略。
 */
function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const minutes = totalMinutes % 60
  const totalHours = Math.floor(totalMinutes / 60)
  const days = Math.floor(totalHours / 24)
  const hours = totalHours % 24
  if (days > 0) return hours === 0 ? `${days}天` : `${days}天${hours}小时`
  if (totalHours > 0) return `${totalHours}小时${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`
  if (totalMinutes > 0) return `${totalMinutes}分${String(seconds).padStart(2, '0')}秒`
  return `${seconds}秒`
}

// —— 模块级共享状态：清单 + 面板开关 + 形态 + 会话视图在位标记 ——
// 纪律：这些变量是 useSyncExternalStore 的快照源，只在 emit() 前后成对更新；
// "内容没变就提前 return"必须发生在赋值之前，否则 React 会在下次渲染时发现
// 快照变了却没收到通知（getSnapshot 缓存被破坏）。
let todos: readonly TodoItem[] = []
let panelOpen = false
let collapsed = false
// 桥组件（TodoBridge）只挂载在会话视图里：它挂载 ⇔ 当前处于会话界面。
// 浮窗据此限定显示范围，不跟到插件页等其他界面。
let conversationActive = false
// 轮次边界保留标记：turn/start 把投影重置为 null 时，面板不清空，而是淡化
// 显示上一轮清单（配"上一轮"标签），等新清单写入再替换——消除"发消息后
// 清单闪空"。显式写空清单（[]）仍然正常清空：投影里 null 与 [] 可区分。
let listStale = false
// 当前动作（A）：模型此刻正在执行的工具（"pwsh · 运行测试"）或泛化执行指示
// （"执行中…"），两次清单写入之间由聊天 store 实时驱动；空闲为空串。
let currentAction = ''
// 子代理区块展开态：放在模块 store 而不是 TodoCard 的 useState——TodoCard 不随
// 会话切换卸载，组件 state 会让展开状态跨会话残留；resetSessionScope 里一并复位。
let subagentsExpanded = false
// 面板位置（自由模式）：null = 默认锚定（对话列右缘 + 顶部 68px）。用户拖动后
// 写入 {x,y} 并持久化 localStorage（仅坐标数字，无个人数据），重进会话/重启保持。
const POS_STORAGE_KEY = 'dsh-todo-plus.panelPos'
const PANEL_WIDTH_COLLAPSED = 240
const PANEL_WIDTH_EXPANDED = 380
let panelPos: { x: number; y: number } | null = loadPanelPos()
const listeners = new Set<() => void>()

function loadPanelPos(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (typeof p?.x === 'number' && typeof p?.y === 'number') return { x: p.x, y: p.y }
  } catch { /* 隐私模式/存储损坏：回退默认锚定定位 */ }
  return null
}

function savePanelPos(): void {
  try {
    if (panelPos) localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(panelPos))
    else localStorage.removeItem(POS_STORAGE_KEY)
  } catch { /* 写入失败（配额/隐私模式）：位置仅本次会话生效 */ }
}

/** 把面板左上角坐标钳制在视口内（顶部至少留 60px 可见，四边至少 8px 边距）。 */
function clampPos(x: number, y: number, width: number): { x: number; y: number } {
  const maxX = Math.max(8, window.innerWidth - width - 8)
  const maxY = Math.max(8, window.innerHeight - 60)
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) }
}

function setPanelPos(pos: { x: number; y: number } | null, persist = false): void {
  const changed = (pos === null) !== (panelPos === null)
    || (pos !== null && panelPos !== null && (pos.x !== panelPos.x || pos.y !== panelPos.y))
  panelPos = pos
  if (persist) savePanelPos()
  if (changed) emit()
}

function emit(): void {
  for (const listener of listeners) listener()
}

function setCurrentAction(action: string): void {
  if (currentAction === action) return
  currentAction = action
  emit()
}

function setTodos(next: readonly TodoItem[] | null | undefined, opts?: { autoOpen?: boolean; prev?: readonly TodoItem[] | null }): void {
  const value = next ?? []
  // 轮次边界判定：投影值为 null（turn/start 重置）且上一帧有清单且当前显示有清单。
  // prev 用的是上一帧"原始投影值"（bridge 维护），连续两轮没写清单时第二帧 prev
  // 已是 null，保留会被正常清空——旧计划在连续无维护时不无限滞留。
  if (next === null && (opts?.prev?.length ?? 0) > 0 && todos.length > 0) {
    if (!listStale) {
      listStale = true
      emit()
    }
    return
  }
  const changed = value.length !== todos.length || value.some((t, i) => t !== todos[i])
  if (!changed && !listStale) return
  todos = value
  listStale = false
  // 面板联动规则：模型的实时清单写入确保面板打开（关了就重开）；空清单不打开。
  // 投影"注水"（重进会话/切换会话时的首次历史同步）autoOpen=false——用户关了就保持关着。
  if (value.length > 0 && (opts?.autoOpen ?? true)) panelOpen = true
  emit()
}

/** 换会话：清空保留标记与残留清单，避免上一个会话的清单串显到新会话。 */
function resetSessionScope(): void {
  listStale = false
  const hadTodos = todos.length > 0
  if (hadTodos) todos = []
  // 子代理条目同样按会话隔离，避免上一会话的子代理串显到新会话；展开态一并复位
  const hadSubagents = subagents.length > 0 || subagentsExpanded
  activeSessionId = undefined
  // 引用置换同样要有守卫：本来就为空时换新 [] 会让 getSnapshot 在无 emit 的情况下
  // 返回新引用（成对更新纪律：赋值要么与 emit 成对，要么干脆不发生）
  if (subagents.length > 0) subagents = []
  subagentsExpanded = false
  if (hadTodos || hadSubagents) emit()
}

function setPanelOpen(open: boolean): void {
  if (panelOpen === open) return
  panelOpen = open
  emit()
}

function setCollapsed(next: boolean): void {
  if (collapsed === next) return
  collapsed = next
  emit()
}

function setSubagentsExpanded(next: boolean): void {
  if (subagentsExpanded === next) return
  subagentsExpanded = next
  emit()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// —— 展示辅助 ——

/** 单条任务的状态点颜色（沿用内置面板的 done/ongoing/idle 语义） */
function dotColor(status: TodoItem['status']): string {
  if (status === 'completed') return '#3fb950'
  if (status === 'in_progress') return '#58a6ff'
  return '#8b949e'
}

/**
 * 胶囊摘要内容——移植 ZCode `ConversationStatusPanel` 的胶囊优先级链中与
 * 任务清单相关的三档：
 *   1. 进行中项（箭头，最高优先——ZCode 胶囊默认展示的形态）
 *   2. 最近完成项（绿对勾）
 *   3. 待办计数（清单图标 + 完成数/总数）
 */
function capsuleSummary(items: readonly TodoItem[]): { icon: string; text: string; color?: string } | null {
  const current = items.find(t => t.status === 'in_progress')
  if (current !== undefined) return { icon: '→', text: current.content, color: '#58a6ff' }
  let lastDone: TodoItem | undefined
  for (const t of items) if (t.status === 'completed') lastDone = t
  if (lastDone !== undefined) return { icon: '✓', text: lastDone.content, color: '#3fb950' }
  if (items.length > 0) {
    const done = items.filter(t => t.status === 'completed').length
    return { icon: '☰', text: `待办 ${done}/${items.length}` }
  }
  return null
}

const smallButtonStyle: CSSProperties = {
  fontSize: 11, padding: '2px 8px', borderRadius: 'var(--dsw-radius-sm, 8px)',
  border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))', background: 'transparent',
  color: 'inherit', cursor: 'pointer', opacity: 0.8,
}

/** 复制反馈的展示时长（毫秒）：短暂提示后按钮恢复原文案，不阻塞面板交互。 */
const COPY_FEEDBACK_MS = 1800
type CopyFeedback = 'idle' | 'copied' | 'failed' | 'empty'

/**
 * 把文本写入系统剪贴板，任何失败都只返回 false，绝不抛错。
 * 优先使用异步 Clipboard API；不可用或被拒绝时退回到临时 textarea +
 * document.execCommand('copy')，并在 finally 中移除临时节点、恢复原焦点。
 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
    if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
      await clipboard.writeText(text)
      return true
    }
  } catch { /* Clipboard API 不可用/被拒绝：走下面的降级路径 */ }
  try {
    if (typeof document === 'undefined') return false
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.setAttribute('aria-hidden', 'true')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    const active = document.activeElement as HTMLElement | null
    document.body.appendChild(textarea)
    try {
      textarea.focus()
      textarea.select()
      textarea.setSelectionRange(0, textarea.value.length)
      return typeof document.execCommand === 'function' && document.execCommand('copy')
    } finally {
      textarea.remove()
      if (active !== null) {
        try { active.focus() } catch { /* 恢复焦点失败不影响复制结果 */ }
      }
    }
  } catch {
    return false
  }
}

/**
 * 隐形桥组件：订阅 'todos' 投影 → 写入模块级 store。
 * 渲染一个零尺寸标记（视觉上不可见，官方 TodoPanel 空清单时也返回 null，同机制），
 * 兼作浮窗的水平定位锚点。
 *
 * 桥的挂载边界有三个用途：
 *   1. 会话范围：挂载 ⇔ 处于会话界面 → conversationActive 控制浮窗只在会话里显示；
 *   2. 注水判别：会话边界（挂载或 sessionId 变化）后的短时间内，投影会把会话里
 *      已有的清单分多次同步进来（实测不止一次发射），这些一律视为"历史注水"，
 *      只写数据不自动弹开；边界窗口之后的投影变化才是模型实时写入，才触发弹出。
 *
 * 已知局限：若单个会话的历史恢复耗时超过窗口期，尾部仍会被当成实时写入而弹开
 * （代价：用户手动关一次）；换来的确定性是窗口期后的实时写入总能正常弹出。
 */
const HYDRATION_WINDOW_MS = 2000

/**
 * 从聊天 store 推导"当前动作"：最后一个已发出但还没有对应 tool-result 的工具调用。
 * 会话节点流里 tool-result 带 callId（已完成），assistant 节点的 blocks 里带挂起的
 * 调用（call.callId / 或块自身带 callId）。两者对账，没有 result 的就是正在执行的。
 * 返回"工具名 · 参数摘要"字符串（原始值，可安全用作 useSyncExternalStore 快照）；
 * 无正在执行的动作时返回空串。只扫描尾部 ~80 个节点，开销可忽略。
 */
function deriveCurrentAction(s: any): string {
  const nodes = s?.legacy?.nodes ?? s?.nodes
  if (!nodes) return ''
  const vals: any[] = Object.values(nodes)
  const done = new Set<string>()
  let pending: { name?: string; argsRaw?: string; callId?: string } | null = null
  for (let i = vals.length - 1; i >= 0 && i >= vals.length - 80; i--) {
    const n = vals[i]
    if (n?.kind === 'tool-result' && n.callId !== undefined) {
      done.add(String(n.callId))
      if (pending) break
    } else if (n?.kind === 'assistant' && Array.isArray(n?.blocks)) {
      for (let j = n.blocks.length - 1; j >= 0; j--) {
        const b = n.blocks[j]
        const call = b?.call ?? (b?.callId ? b : null)
        if (call?.name && call.callId !== undefined) {
          if (!done.has(String(call.callId))) {
            pending = call
            break
          }
        }
      }
      if (pending) break
    }
  }
  if (!pending?.name) return ''
  const name = String(pending.name)
  let detail = ''
  try {
    const a = JSON.parse(pending.argsRaw ?? '{}')
    detail = String(a.description ?? a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.query ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 44)
  } catch { /* argsRaw 不是 JSON 时保持空摘要 */ }
  return detail ? `${name} · ${detail}` : name
}

function TodoBridge(props: {
  useProjection?: (key: 'todos') => readonly TodoItem[] | null
  useSession?: (selector: (s: any) => any) => any
  useChat?: (selector: (s: any) => any) => any
  sessionId?: string | number
}): ReactElement {
  const value = props.useProjection?.('todos') ?? null
  const boundaryAt = useRef(0)
  // 上一帧原始投影值：null（轮次边界）与 []（显式清空）的判别依据
  const prevValue = useRef<readonly TodoItem[] | null>(null)
  // —— 当前动作（A）：模型已发出调用但还没有 tool-result 的那个工具，即"此刻在干什么"。
  // 选择器返回字符串（原始值比较安全），两次清单写入之间也能给出实时反馈。
  const running = props.useSession?.((s: any) => !!s?.running)
  const chatAction = props.useChat?.((s: any) => deriveCurrentAction(s)) ?? ''
  useEffect(() => {
    // 会话边界：挂载和 sessionId 变化都会重置注水窗口，并清掉跨会话的残留显示
    boundaryAt.current = performance.now()
    resetSessionScope()
    activeSessionId = props.sessionId
    // 立即用当前快照派生一次（refreshSubagents 是纯读）：快照里已有 catalog 的
    // 二次进入场景不等 refreshProjections 的回程就能显示。
    refreshSubagents()
    // 子代理目录投影默认可能未激活：与官方 dsh-client-ui-subagent 的
    // prepareCatalog 同样显式刷新一次，之后由 sessions.list 订阅跟随增量。
    if (props.sessionId !== undefined && sessionsService !== null) {
      try {
        // rejection 也要接住：只 void 不 .catch 的话，意外 reject 会变成
        // unhandled rejection（官方 ui-subagent 同样显式 .catch）
        sessionsService.refreshProjections(props.sessionId)
          .catch(() => { /* 投影刷新失败不影响清单主体 */ })
      } catch { /* 投影刷新失败不影响清单主体 */ }
    }
  }, [props.sessionId])
  useEffect(() => {
    conversationActive = true
    emit()
    return () => {
      conversationActive = false
      emit()
    }
  }, [])
  useEffect(() => {
    const live = performance.now() - boundaryAt.current > HYDRATION_WINDOW_MS
    setTodos(value, { autoOpen: live, prev: prevValue.current })
    prevValue.current = value
  }, [value])
  useEffect(() => {
    setCurrentAction(chatAction || (running ? '执行中…' : ''))
  }, [chatAction, running])
  // 零尺寸标记：它挂在会话输入区（dock 槽位）里，浮窗用它做水平锚点——
  // 面板贴着对话内容列的右缘，而不是窗口右缘（窗口宽时避免落到内容区外的空白带）。
  return <span id={ANCHOR_ID} aria-hidden style={{ position: 'absolute', width: 0, height: 0 }} />
}

/** 会话标题栏的"任务清单"按钮：开关浮动卡片（面板被关闭后的手动入口）。 */
function TodoHeaderAction(_props: unknown): ReactElement {
  return (
    <button
      type="button"
      title="任务清单"
      aria-label="任务清单"
      onClick={() => setPanelOpen(!panelOpen)}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        fontSize: 12, padding: '3px 9px', borderRadius: 'var(--dsw-radius-sm, 8px)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))', background: 'transparent',
        color: 'inherit', cursor: 'pointer', opacity: 0.85,
      }}
    >
      <span aria-hidden>☰</span>
      任务清单
    </button>
  )
}

/** 浮动卡片本体：展开态 = 清单卡片；胶囊态 = 当前任务摘要药丸。 */
function TodoCard(props: { panelPos: { x: number; y: number } }): ReactElement {
  const items = useSyncExternalStore(subscribe, () => todos, () => todos)
  // collapsed 也是快照源：不订阅的话，收起/展开按钮点了 emit 也不会触发本组件重渲染
  const collapsedNow = useSyncExternalStore(subscribe, () => collapsed, () => collapsed)
  const stale = useSyncExternalStore(subscribe, () => listStale, () => listStale)
  // 当前动作（A）：模型此刻在执行的工具，两次清单写入之间的实时反馈
  const action = useSyncExternalStore(subscribe, () => currentAction, () => currentAction)
  // 子代理条目：必须配对订阅——读到 store 却不订阅是历史上三次 bug 的根因。
  const subs = useSyncExternalStore(subscribe, () => subagents, () => subagents)
  // 展开态同样在模块 store 里（跨会话复位由 resetSessionScope 负责），需配对订阅
  const subagentsExpandedNow = useSyncExternalStore(subscribe, () => subagentsExpanded, () => subagentsExpanded)
  const completed = items.filter(t => t.status === 'completed').length
  const inProgress = items.filter(t => t.status === 'in_progress').length

  // —— 复制清单（Markdown）：状态只影响按钮文案/颜色，短暂展示后自动恢复 ——
  const [copyState, setCopyState] = useState<CopyFeedback>('idle')
  const copyTimer = useRef<number | null>(null)
  const copyAlive = useRef(true)
  useEffect(() => {
    copyAlive.current = true
    return () => {
      copyAlive.current = false
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current)
        copyTimer.current = null
      }
    }
  }, [])
  const flashCopyState = (next: Exclude<CopyFeedback, 'idle'>): void => {
    if (!copyAlive.current) return
    setCopyState(next)
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => {
      copyTimer.current = null
      if (copyAlive.current) setCopyState('idle')
    }, COPY_FEEDBACK_MS)
  }
  const onCopyClick = (): void => {
    const markdown = formatTodoChecklist(items)
    if (markdown === null) {
      flashCopyState('empty')
      return
    }
    // copyTextToClipboard 内部已捕获全部异常；第二个回调再兜底，保证不产生 unhandled rejection。
    void copyTextToClipboard(markdown).then(
      ok => flashCopyState(ok ? 'copied' : 'failed'),
      () => flashCopyState('failed'),
    )
  }
  const copyLabel = copyState === 'copied' ? '已复制 ✓'
    : copyState === 'failed' ? '复制失败'
      : copyState === 'empty' ? '清单为空'
        : '复制清单'
  const copyTitle = copyState === 'copied' ? '已复制到剪贴板'
    : copyState === 'failed' ? '复制失败，请手动选择清单文本复制'
      : copyState === 'empty' ? '清单为空，暂无可复制内容'
        : '复制当前清单为 Markdown'

  // —— 头部拖动（pointer capture，鼠标/触屏通吃）：按钮不参与，双击头部复位 ——
  const widthNow = collapsedNow ? PANEL_WIDTH_COLLAPSED : PANEL_WIDTH_EXPANDED
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: props.panelPos.x, origY: props.panelPos.y }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 合成事件/指针已释放时可能抛错，拖动仍可工作 */ }
  }
  const onHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current
    if (!d) return
    setPanelPos(clampPos(d.origX + e.clientX - d.startX, d.origY + e.clientY - d.startY, widthNow))
  }
  const onHeaderPointerUp = (): void => {
    if (!dragRef.current) return
    dragRef.current = null
    savePanelPos()
  }
  const onHeaderDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).closest('button')) return
    setPanelPos(null, true)
  }

  const actionLine = action ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, opacity: 0.6, minHeight: 16 }}>
      <span aria-hidden>⚙</span>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{action}</span>
    </div>
  ) : null

  // 子代理区块：父会话有直接子代理时显示。运行数优先展示，点标题展开/收起明细。
  // 折叠态只占一行，避免没有子代理的普通会话出现任何额外视觉噪音。
  const runningSubs = subs.filter(s => s.running).length
  const subagentLine = subs.length > 0 ? (
    <div style={{ marginTop: actionLine ? 6 : 0, fontSize: 11 }}>
      <button
        type="button"
        onClick={() => setSubagentsExpanded(!subagentsExpandedNow)}
        title="展开/收起子代理状态"
        aria-label="展开或收起子代理状态"
        style={{
          display: 'flex', alignItems: 'center', gap: 6, width: '100%',
          padding: 0, background: 'transparent', border: 'none', color: 'inherit',
          fontSize: 11, cursor: 'pointer', opacity: 0.7, textAlign: 'left',
        }}>
        <span aria-hidden>{subagentsExpandedNow ? '▾' : '▸'}</span>
        <span>子代理</span>
        <span style={{ opacity: 0.85 }}>
          {runningSubs > 0 ? `${runningSubs} 运行中` : `${subs.length} 个`}
        </span>
      </button>
      {subagentsExpandedNow && (
        <div style={{ display: 'grid', gap: 4, marginTop: 5, paddingLeft: 4 }}>
          {subs.map(s => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }} title={`${s.mode} · ${s.id}`}>
              <span aria-hidden style={{
                flex: 'none', width: 6, height: 6, borderRadius: '50%',
                background: s.running ? '#58a6ff' : '#8b949e',
                boxShadow: s.running ? '0 0 0 2px rgba(88,166,255,0.2)' : 'none',
              }} />
              <span style={{
                minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
              }}>{s.label}</span>
              <span style={{ flex: 'none', opacity: 0.55, fontVariantNumeric: 'tabular-nums' }}>
                {s.running ? formatDuration(s.durationMs) : s.mode}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  ) : null

  const header = (
    <div
      onPointerDown={onHeaderPointerDown}
      onPointerMove={onHeaderPointerMove}
      onPointerUp={onHeaderPointerUp}
      onPointerCancel={onHeaderPointerUp}
      onDoubleClick={onHeaderDoubleClick}
      title="拖动移动面板；双击复位到默认位置"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', rowGap: 6,
        fontSize: 12, fontWeight: 600, opacity: 0.85, marginBottom: collapsedNow ? 0 : 10,
        cursor: 'grab', touchAction: 'none', userSelect: 'none',
      }}>
      <span>任务清单</span>
      {stale && (
        <span title="新一轮开始，等待模型更新清单" style={{
          fontWeight: 400, fontSize: 10, padding: '1px 6px', borderRadius: 999,
          border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))', opacity: 0.7,
        }}>
          上一轮
        </span>
      )}
      {!collapsedNow && (
        <span style={{ fontWeight: 400, opacity: 0.7 }}>
          {completed}/{items.length}{inProgress > 0 ? ` · ${inProgress} 进行中` : ''}
        </span>
      )}
      <span style={{ flex: 1 }} />
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
        {!collapsedNow && (
          <button
            type="button"
            onClick={onCopyClick}
            title={copyTitle}
            aria-live="polite"
            style={{
              ...smallButtonStyle,
              color: copyState === 'copied' ? '#3fb950' : copyState === 'failed' ? '#f85149' : 'inherit',
            }}
          >
            {copyLabel}
          </button>
        )}
        <button type="button" onClick={() => setCollapsed(!collapsedNow)} title={collapsedNow ? '展开状态' : '收起为胶囊'} style={smallButtonStyle}>
          {collapsedNow ? '展开状态' : '收起为胶囊'}
        </button>
        <button type="button" onClick={() => setPanelOpen(false)} title="关闭" aria-label="关闭任务清单面板" style={smallButtonStyle}>
          ✕
        </button>
      </span>
    </div>
  )

  if (items.length === 0) {
    return (
      <div style={{ padding: '10px 14px 12px' }}>
        {header}
        {actionLine}
        {subagentLine}
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: actionLine || subagentLine ? 6 : 0 }}>
          暂无任务。模型调用 todo_write_plus 后，清单会实时出现在这里。
        </div>
      </div>
    )
  }

  if (collapsedNow) {
    // 胶囊：ZCode 优先级链——进行中项 → 最近完成项 → 待办计数
    const summary = capsuleSummary(items)
    return (
      <div style={{ padding: '8px 10px' }}>
        {header}
        {actionLine}
        {subagentLine}
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="展开状态"
          aria-label="展开状态"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            maxWidth: '100%', fontSize: 12, padding: '5px 12px', borderRadius: 999,
            border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))', background: 'transparent',
            color: 'inherit', cursor: 'pointer', opacity: stale ? 0.6 : undefined,
          }}
        >
          {summary === null ? '任务清单' : (
            <>
              <span aria-hidden style={{ flex: 'none', color: summary.color ?? 'inherit', opacity: summary.color === undefined ? 0.75 : 1 }}>
                {summary.icon}
              </span>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {summary.text}
              </span>
            </>
          )}
        </button>
      </div>
    )
  }

  return (
    <div style={{ padding: '10px 14px 14px', fontFamily: 'inherit' }}>
      {header}
      {actionLine}
      {subagentLine}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8, opacity: stale ? 0.6 : undefined }}>
        {items.map((todo, index) => (
          // key 带序号：模型有时会提交两条文字完全相同的待办（服务端会加后缀去重，
          // 但历史日志里可能已有重复内容），只按 content 做 key 会让 React 合并/漏渲染条目。
          <li key={`${index}:${todo.content}`} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 13, lineHeight: 1.5 }}>
            <span aria-hidden style={{
              flex: 'none', width: 8, height: 8, borderRadius: '50%',
              background: dotColor(todo.status), marginTop: 5,
              boxShadow: todo.status === 'in_progress' ? '0 0 0 3px rgba(88,166,255,0.2)' : 'none',
            }} />
            <span style={{
              textDecoration: todo.status === 'completed' ? 'line-through' : 'none',
              opacity: todo.status === 'completed' ? 0.55 : todo.status === 'pending' ? 0.75 : 1,
              wordBreak: 'break-word',
            }}>
              {todo.content}
              {todo.priority ? (
                <span style={{
                  marginLeft: 6, fontSize: 11, padding: '1px 5px', borderRadius: 4,
                  border: '1px solid currentColor', opacity: 0.65, verticalAlign: '1px',
                }}>
                  {todo.priority}
                </span>
              ) : null}
              {todo.status === 'in_progress' ? (
                <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.6, fontStyle: 'italic' }}>
                  进行中
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * 浮窗水平锚点的右缘 x 坐标：从零尺寸标记向上找第一个有实质宽度（≥500px）的
 * 祖先——即对话内容列（composer stack）。不能直接用标记自身：它在 dock 容器的
 * 左缘（零尺寸），right=left。找不到（理论上仅会话视图外）返回 NaN。
 */
function anchorRightEdge(): number {
  let el: HTMLElement | null = document.getElementById(ANCHOR_ID)
  while (el && el !== document.body) {
    const rect = el.getBoundingClientRect()
    if (rect.width >= 500) return rect.right
    el = el.parentElement
  }
  return NaN
}

/** 浮动卡片容器：fixed 定位，pointer-events 只落在卡片上，不挡页面其余部分。 */
function TodoOverlay(): ReactElement | null {
  const open = useSyncExternalStore(subscribe, () => panelOpen, () => panelOpen)
  // 只在会话界面显示：桥组件卸载（去了插件页等）时 conversationActive=false，浮窗隐藏
  const active = useSyncExternalStore(subscribe, () => conversationActive, () => conversationActive)
  // 订阅 collapsed：宽度随形态即时切换（240 胶囊 / 380 展开）；清单本体由 TodoCard 自行订阅
  const collapsedNow = useSyncExternalStore(subscribe, () => collapsed, () => collapsed)
  // 订阅 panelPos：拖动时 position 由本组件渲染，不订阅的话拖动了也不重渲染
  // （0.5.3 collapsed 无订阅是同类错误——store 变了但拥有样式的组件不知道）
  const posNow = useSyncExternalStore(subscribe, () => panelPos, () => panelPos)
  // 窗口尺寸变化时锚点位置会变，强制重算一次
  const [, resizeTick] = useState(0)
  useEffect(() => {
    const onResize = () => resizeTick(n => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  if (!open || !active) return null
  const width = collapsedNow ? PANEL_WIDTH_COLLAPSED : PANEL_WIDTH_EXPANDED
  // 定位两种模式：自由模式（用户拖过，用记忆坐标并钳制进视口）优先；默认模式
  // 锚定对话内容列右缘（同 ZCode 面板在窗格内的观感；锚点缺失时回退窗口右缘 20px）。
  const freePos = posNow ? clampPos(posNow.x, posNow.y, width) : null
  const anchorRight = freePos ? NaN : anchorRightEdge()
  const anchored = !freePos && Number.isFinite(anchorRight)
  const anchoredLeft = anchored
    ? Math.max(12, Math.min(anchorRight - width, window.innerWidth - width - 12))
    : NaN
  // 实际渲染位置（也是拖动的起始基准）：自由模式 = 钳制后坐标；锚定 = 计算结果；回退 = 窗口右缘
  // 默认顶部 100px：给窗口顶部的应用工具栏（目录选择器/更多/侧栏开关一带）留出
  // 完整空间——68px 在桌面端会遮住工具栏下半（用户反馈），100px 两端都不遮挡。
  const defaultTop = 100
  const effPos = freePos
    ? { x: freePos.x, y: freePos.y }
    : anchored
      ? { x: anchoredLeft, y: defaultTop }
      : { x: window.innerWidth - width - 20, y: defaultTop }
  return (
    <div style={{
      position: 'absolute', top: effPos.y, width,
      left: effPos.x,
      maxHeight: 'calc(100vh - 180px)', overflowY: 'auto',
      // 浮层材质复刻 dsh 原生菜单（实测其悬浮面板配方）：
      // 半透明表面 + blur(40px) 毛玻璃；描边不是 border，而是 boxShadow 里的
      // 0.5px 发丝环（暗色主题为白 16%）+ 两层 4%~5% 超柔投影；圆角取
      // --dsw-radius-lg(16px)。全部走宿主 token，亮暗主题自动跟随。
      background: 'var(--dsw-menu-surface-fill, rgba(67, 69, 74, 0.45))',
      backdropFilter: 'blur(40px) saturate(1.5)',
      WebkitBackdropFilter: 'blur(40px) saturate(1.5)',
      boxShadow: '0 0 0 0.5px var(--dsw-alias-border-l3, rgba(255,255,255,0.16)), 0 3px 8px rgba(0,0,0,0.04), 0 0 20px rgba(0,0,0,0.05)',
      borderRadius: 'var(--dsw-radius-lg, 16px)',
      color: 'var(--dsw-alias-label-primary, #e6e6e6)',
      pointerEvents: 'auto',
      transition: 'width 240ms ease',
    }}>
      <TodoCard panelPos={effPos} />
    </div>
  )
}

// —— 独立 React 根的挂载（与槽位渲染树完全分离）——
let overlayMounted = false

function ensureOverlayRoot(): void {
  if (overlayMounted || typeof document === 'undefined') return
  const host = document.createElement('div')
  host.id = 'dsh-todo-plus-overlay'
  // 容器不拦截任何事件；只有卡片本体（pointerEvents:auto）可交互
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;'
  document.body.appendChild(host)
  createRoot(host).render(<TodoOverlay />)
  overlayMounted = true
}

// apply 重入守卫：宿主可能对同一模块实例多次调用 apply（禁用后重新启用等），
// 不设防的话 sessions 订阅与秒级 interval 会翻倍（双浮窗 + 双 tick）。
// 跨热刷新的旧实例残留与 overlay root 的既有问题同类，这里不额外处理。
let subagentBridgeApplied = false

/**
 * 客户端半插件入口。由客户端模块系统在物化时调用（懒 CJS 工厂）。
 * 只导出命名成员（apply/inject），绝不加 export default——
 * Loader 的 unwrapExports 会折叠模块并丢弃 inject（官方 postmortem 0001）。
 */
export function apply(ctx: ClientCtx): void {
  // 独立浮窗的 React 根（document 就绪后挂载）
  ensureOverlayRoot()

  // 子代理状态：订阅全局 sessions.list 投影快照（不依赖槽位透传新 props）。
  // 服务缺失或抛错时静默关闭该区块，清单主体完全不受影响。
  if (!subagentBridgeApplied) {
    subagentBridgeApplied = true
    // cordis 4 的服务隔离语义：未在 inject 声明的服务属性访问一律 throw（而不是
    // 返回 undefined），所以裸写 `ctx.sessions ?? null` 的"缺服务"分支实际不可达，
    // throw 会沿 apply 冒泡让整条 entry 激活失败、面板一起死。也不能把 sessions
    // 加进 export const inject——老宿主没有该服务时插件会永久 pending，同样整块
    // 失效。这里 catch 住得到 null，走下面的静默降级路径。
    try { sessionsService = ctx.sessions ?? null } catch { sessionsService = null }
    if (sessionsService !== null) {
      let subscribed = false
      try {
        sessionsService.list.subscribe(refreshSubagents)
        subscribed = true
      } catch { sessionsService = null }
      // 只有订阅成功才挂初始派生与秒级 tick：订阅失败置 null 后 interval 不再挂上
      if (subscribed) {
        refreshSubagents()
        // 运行中条目的时长要每秒跳动：重新派生一次即可，变化才 emit。
        window.setInterval(() => {
          if (subagents.some(s => s.running)) refreshSubagents()
        }, 1000)
      }
    }
  }

  // 数据桥：dock 槽位（有 useProjection）订阅投影，喂给模块级 store
  ctx.slots.inject('conversation.input.dock', () => {
    ctx.slots.register({ name: 'conversation.input.dock', id: BRIDGE_ID, order: 50 }, TodoBridge)
  })

  // 会话标题栏按钮：手动开关浮窗
  ctx.slots.inject('conversation.session.header.actions', () => {
    ctx.slots.register({ name: 'conversation.session.header.actions', id: HEADER_ACTION_ID, order: 50 }, TodoHeaderAction)
  })
}

export const inject = ['slots']
