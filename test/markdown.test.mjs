import test from 'node:test'
import assert from 'node:assert/strict'

import { countTodos, formatTodoChecklist } from '../src/markdown.ts'

test('empty list returns null instead of empty content', () => {
  assert.equal(formatTodoChecklist([]), null)
})

test('renders title, progress, checklist boxes, priorities and in-progress marker', () => {
  const markdown = formatTodoChecklist([
    { content: '搭建项目骨架', status: 'completed', priority: 'high' },
    { content: '实现复制逻辑', status: 'in_progress', priority: 'medium' },
    { content: '补充文档', status: 'pending' },
    { content: '修复问题', status: 'pending', priority: 'low' },
  ])
  assert.equal(markdown, [
    '## 任务清单（1/4 已完成 · 1 进行中）',
    '',
    '- [x] 搭建项目骨架 [high]',
    '- [ ] 实现复制逻辑 [medium]（进行中）',
    '- [ ] 补充文档',
    '- [ ] 修复问题 [low]',
  ].join('\n'))
})

test('heading omits the in-progress suffix when nothing is in progress', () => {
  const markdown = formatTodoChecklist([
    { content: '已完成项', status: 'completed' },
    { content: '待办项', status: 'pending' },
  ])
  assert.equal(markdown, [
    '## 任务清单（1/2 已完成）',
    '',
    '- [x] 已完成项',
    '- [ ] 待办项',
  ].join('\n'))
})

test('only completed tasks are checked; pending and in_progress stay unchecked', () => {
  const markdown = formatTodoChecklist([
    { content: 'a', status: 'pending' },
    { content: 'b', status: 'in_progress' },
    { content: 'c', status: 'completed' },
  ])
  const lines = markdown.split('\n').filter(line => line.startsWith('- '))
  assert.deepEqual(lines, ['- [ ] a', '- [ ] b（进行中）', '- [x] c'])
})

test('collapses line breaks and surrounding whitespace so each task stays on one line', () => {
  const markdown = formatTodoChecklist([
    { content: '  第一行\n第二行\r\n\t第三行  ', status: 'pending' },
  ])
  assert.equal(markdown, [
    '## 任务清单（0/1 已完成）',
    '',
    '- [ ] 第一行 第二行 第三行',
  ].join('\n'))
  assert.equal(markdown.split('\n').filter(line => line.startsWith('- ')).length, 1)
})

test('preserves order and duplicate entries', () => {
  const markdown = formatTodoChecklist([
    { content: '重复项', status: 'pending' },
    { content: '重复项', status: 'completed' },
  ])
  const lines = markdown.split('\n').filter(line => line.startsWith('- '))
  assert.deepEqual(lines, ['- [ ] 重复项', '- [x] 重复项'])
})

test('countTodos counts every status', () => {
  const counts = countTodos([
    { content: 'a', status: 'completed' },
    { content: 'b', status: 'completed' },
    { content: 'c', status: 'in_progress' },
    { content: 'd', status: 'pending' },
  ])
  assert.deepEqual(counts, { total: 4, completed: 2, inProgress: 1, pending: 1 })
})

test('every non-empty checklist line is a valid markdown task item', () => {
  const markdown = formatTodoChecklist([
    { content: 'one', status: 'completed', priority: 'high' },
    { content: 'two', status: 'in_progress' },
    { content: 'three', status: 'pending', priority: 'low' },
  ])
  const taskLines = markdown.split('\n').filter(line => line !== '' && !line.startsWith('## '))
  assert.equal(taskLines.length, 3)
  for (const line of taskLines) {
    assert.match(line, /^- \[[ x]\] .+/)
  }
})
