export type AIAction =
  | { type: 'create_task'; title: string; due_date?: string | null; project_id?: string | null }
  | { type: 'update_task'; task_id: string; title?: string; description?: string | null; due_date?: string | null }
  | { type: 'complete_task'; task_id: string }
  | { type: 'create_note'; title: string; body: string }
  | { type: 'update_note'; note_id: string; title?: string; body?: string }
  | { type: 'create_project'; name: string; description?: string | null }

export type ParsedAssistantReply = { reply: string; actions: AIAction[] }

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, maximum = 5000) => typeof value === 'string' ? value.trim().slice(0, maximum) : ''
const date = (value: unknown): string | null | undefined => {
  if (value === null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? undefined : value
}

function parseAction(value: unknown): AIAction | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'create_task': {
      const title = text(value.title, 200)
      const dueDate = value.due_date === undefined ? undefined : date(value.due_date)
      if (!title || dueDate === undefined) return null
      return { type: value.type, title, ...(dueDate !== undefined ? { due_date: dueDate } : {}), ...(typeof value.project_id === 'string' ? { project_id: value.project_id.slice(0, 80) } : {}) }
    }
    case 'update_task': {
      const taskId = text(value.task_id, 80)
      const dueDate = value.due_date === undefined ? undefined : date(value.due_date)
      if (!taskId || dueDate === undefined) return null
      const title = value.title === undefined ? undefined : text(value.title, 200)
      const description = value.description === undefined ? undefined : value.description === null ? null : text(value.description, 4000)
      if (title === '') return null
      return { type: value.type, task_id: taskId, ...(title !== undefined ? { title } : {}), ...(description !== undefined ? { description } : {}), ...(dueDate !== undefined ? { due_date: dueDate } : {}) }
    }
    case 'complete_task': {
      const taskId = text(value.task_id, 80)
      return taskId ? { type: value.type, task_id: taskId } : null
    }
    case 'create_note': {
      const title = text(value.title, 200), body = text(value.body, 8000)
      return title && body ? { type: value.type, title, body } : null
    }
    case 'update_note': {
      const noteId = text(value.note_id, 80)
      const title = value.title === undefined ? undefined : text(value.title, 200)
      const body = value.body === undefined ? undefined : text(value.body, 8000)
      if (!noteId || title === '' || body === '') return null
      return { type: value.type, note_id: noteId, ...(title !== undefined ? { title } : {}), ...(body !== undefined ? { body } : {}) }
    }
    case 'create_project': {
      const name = text(value.name, 200)
      const description = value.description === undefined ? undefined : value.description === null ? null : text(value.description, 2000)
      return name ? { type: value.type, name, ...(description !== undefined ? { description } : {}) } : null
    }
    default: return null
  }
}

export function parseAssistantReply(value: string): ParsedAssistantReply {
  const stripped = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    const parsed: unknown = JSON.parse(stripped)
    if (isRecord(parsed) && typeof parsed.reply === 'string') {
      const candidates = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 5) : []
      return { reply: text(parsed.reply, 4000), actions: candidates.map(parseAction).filter((action): action is AIAction => action !== null) }
    }
  } catch { /* Providers may return plain text instead of the requested JSON envelope. */ }
  return { reply: value.trim(), actions: [] }
}
