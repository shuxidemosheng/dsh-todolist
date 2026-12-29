/**
 * 把当前任务清单渲染为可复制到剪贴板的 Markdown checklist。
 *
 * 纯函数、无 DOM 依赖：供浮动面板的「复制清单」按钮使用，也可单独测试。
 * 与宿主工具结果的 renderChecklist（src/index.ts）相互独立——这里只服务
 * 用户侧导出，不改动会话日志、投影或工具输出格式。
 *
 * @module dsh-todolist/markdown
 */

import type { TodoItem } from './types.js'

/** 任务清单计数（渲染 Markdown 与 UI 反馈共用）。 */
export interface TodoCounts {
  /** 条目总数。 */
  total: number
  /** 已完成数。 */
  completed: number
  /** 进行中数。 */
  inProgress: number
  /** 待办数（含未知状态，防御性归入）。 */
  pending: number
}

/** 统计清单各状态的数量。 */
export function countTodos(items: readonly TodoItem[]): TodoCounts {
  const counts: TodoCounts = { total: items.length, completed: 0, inProgress: 0, pending: 0 }
  for (const item of items) {
    if (item.status === 'completed') counts.completed++
    else if (item.status === 'in_progress') counts.inProgress++
    else counts.pending++
  }
  return counts
}

/**
 * 将任务清单格式化为 Markdown checklist；空清单返回 `null`
 * （调用方据此提示而不是复制空内容）。
 *
 * 输出格式：
 * ```
 * ## 任务清单（1/3 已完成 · 1 进行中）
 *
 * - [x] 已完成项 [high]
 * - [ ] 进行中项 [medium]（进行中）
 * - [ ] 待办项
 * ```
 * - 只有 `completed` 勾选为 `[x]`；`in_progress` / `pending` 都是未勾选 `[ ]`，
 *   `in_progress` 额外追加 `（进行中）` 标记（与工具结果里的 `*(in progress)*` 同义）。
 * - 优先级保留为 `[high]` / `[medium]` / `[low]`，与工具结果中的优先级格式一致。
 * - 任务文本里的换行/连续空白折叠为单个空格并去掉首尾空白，保证一条任务只占一行、
 *   不破坏 checklist 结构。
 */
export function formatTodoChecklist(items: readonly TodoItem[]): string | null {
  if (items.length === 0) return null
  const counts = countTodos(items)
  const summary = counts.inProgress > 0
    ? `${counts.completed}/${counts.total} 已完成 · ${counts.inProgress} 进行中`
    : `${counts.completed}/${counts.total} 已完成`
  const lines = items.map(item => {
    const box = item.status === 'completed' ? 'x' : ' '
    const text = item.content.replace(/\s+/g, ' ').trim()
    const priority = item.priority ? ` [${item.priority}]` : ''
    const active = item.status === 'in_progress' ? '（进行中）' : ''
    return `- [${box}] ${text}${priority}${active}`
  })
  return [`## 任务清单（${summary}）`, '', ...lines].join('\n')
}
