'use server'

// Relocation cases (MASTER_PLAN.md step 4.2, migration 041). The database decides who sees and changes what.

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { NotFoundError } from '@/lib/errors'
import { Id } from '@/lib/validators/common'

export type CaseStage = 'open' | 'searching' | 'booked' | 'moved_in' | 'closed'
export type TaskStatus = 'todo' | 'doing' | 'done' | 'skipped'
export type CaseRole = 'staff' | 'coordinator' | 'employee' | 'hr'

export interface CaseSummary {
  id: string; title: string; stage: CaseStage; arrival_date: string | null; org_name: string | null; employee_name: string | null
  coordinator_name: string | null; my_role: CaseRole; tasks_total: number; tasks_done: number; updated_at: string
}
export interface CaseView {
  id: string; title: string; stage: CaseStage; arrival_date: string | null; workplace: string | null; budget_monthly: number | null
  org_name: string | null; employee_name: string | null; coordinator_name: string | null; my_role: CaseRole
  tasks: { id: string; kind: string; title: string; owner: 'relok' | 'employee' | 'hr'; status: TaskStatus; due_date: string | null; notes: string | null; done_at: string | null }[]
  comments: { id: number; author: string; mine: boolean; body: string; created_at: string }[]
}

export const listMyCases = defineAction(
  { name: 'listMyCases', input: z.object({}).optional() },
  async (_i, { db }) => {
    const { data, error } = await db.rpc('my_cases')
    if (error) throw error
    return (data ?? []) as unknown as CaseSummary[]
  }
)

export const getCase = defineAction(
  { name: 'getCase', input: z.object({ id: Id }) },
  async ({ id }, { db, user }) => {
    const [{ data: c, error: caseError }, { data: tasks, error: tasksError }, { data: comments, error: commentsError }, { data: summary, error: summaryError }] = await Promise.all([
      db.from('relocation_cases').select('id, title, stage, arrival_date, workplace, budget_monthly').eq('id', id).maybeSingle(),
      db.from('case_tasks').select('id, kind, title, owner, status, due_date, notes, done_at').eq('case_id', id).order('sort'),
      db.from('case_comments').select('id, author_id, body, created_at').eq('case_id', id).order('id'),
      db.rpc('my_cases'),
    ])
    const failed = caseError ?? tasksError ?? commentsError ?? summaryError
    if (failed) throw failed
    if (!c) throw new NotFoundError('Case not found.')
    const s = ((summary ?? []) as unknown as CaseSummary[]).find((x) => x.id === id)
    const authorIds = [...new Set((comments ?? []).map((x) => x.author_id).filter(Boolean))] as string[]
    const { data: people } = authorIds.length ? await db.from('profiles').select('user_id, full_name').in('user_id', authorIds) : { data: [] }
    const nameOf = new Map((people ?? []).map((p) => [p.user_id, p.full_name ?? 'Relok']))
    return {
      ...c,
      org_name: s?.org_name ?? null, employee_name: s?.employee_name ?? null, coordinator_name: s?.coordinator_name ?? null,
      my_role: (s?.my_role ?? 'employee') as CaseRole,
      tasks: (tasks ?? []) as CaseView['tasks'],
      comments: (comments ?? []).map((x) => ({ id: x.id, author: nameOf.get(x.author_id ?? '') ?? 'Relok', mine: x.author_id === user.id, body: x.body, created_at: x.created_at })),
    } as CaseView
  }
)

export const updateCaseTask = defineAction(
  {
    name: 'updateCaseTask',
    input: z.object({ taskId: Id, status: z.enum(['todo', 'doing', 'done', 'skipped']), notes: z.string().trim().max(1000).optional(),
      due: z.string().date().optional(), owner: z.enum(['relok', 'employee', 'hr']).optional() }),
  },
  async ({ taskId, status, notes, due, owner }, { db }) => {
    const { error } = await db.rpc('update_case_task', { p_task: taskId, p_status: status, p_notes: notes, p_due: due, p_owner: owner })
    if (error) throw error
    return { status }
  }
)

export const addCaseTask = defineAction(
  { name: 'addCaseTask', input: z.object({ caseId: Id, title: z.string().trim().min(2).max(120), owner: z.enum(['relok', 'employee', 'hr']), due: z.string().date().optional() }) },
  async ({ caseId, title, owner, due }, { db }) => {
    const { error } = await db.rpc('add_case_task', { p_case: caseId, p_title: title, p_owner: owner, p_due: due })
    if (error) throw error
    return { added: true }
  }
)

export const setCaseStage = defineAction(
  { name: 'setCaseStage', input: z.object({ caseId: Id, stage: z.enum(['open', 'searching', 'booked', 'moved_in', 'closed']) }) },
  async ({ caseId, stage }, { db }) => {
    const { error } = await db.rpc('set_case_stage', { p_case: caseId, p_stage: stage })
    if (error) throw error
    return { stage }
  }
)

export const addCaseComment = defineAction(
  { name: 'addCaseComment', input: z.object({ caseId: Id, body: z.string().trim().min(1).max(2000) }), rateLimit: (_i, { user }) => [{ key: `case:comment:${user!.id}`, max: 60, windowSeconds: 3600 }] },
  async ({ caseId, body }, { db }) => {
    const { error } = await db.rpc('add_case_comment', { p_case: caseId, p_body: body })
    if (error) throw error
    return { added: true }
  }
)

/** Staff: open a case from a lead (Admin → Leads) or for a company employee. */
export const openCase = defineAction(
  { name: 'openCase', access: 'staff', input: z.object({ title: z.string().trim().min(2).max(120), leadId: Id.optional(), orgMemberId: Id.optional(), arrival: z.string().date().optional() }) },
  async ({ title, leadId, orgMemberId, arrival }, { db }) => {
    const { data, error } = await db.rpc('staff_open_case', { p_title: title, p_lead: leadId, p_org_member: orgMemberId, p_arrival: arrival })
    if (error) throw error
    return { id: data as unknown as string }
  }
)
