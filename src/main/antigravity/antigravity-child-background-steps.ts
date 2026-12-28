import {
  unquoteTranscriptArg,
  type TranscriptLine
} from './subagents/antigravity-child-transcript-codec'

const TERMINAL_STEP = new Set(['DONE', 'ERROR', 'FAILED', 'CANCELED', 'CANCELLED', 'STOPPED'])
const TIMESTAMPS = /^(?:Created At: [^\n]+\n(?:Completed At: [^\n]+\n)?)+/

type Schedule = { cron: boolean; condition: string }
type RunningStep = { taskId?: string; schedule?: Schedule }

function endedTaskId(result: string): string | undefined {
  return (
    /^Task "([\w-]+\/task-\d+)" (?:cancelled|canceled|is not running)\b/.exec(result)?.[1] ??
    /^(?:Encountered error in step execution: )?cannot kill task "([\w-]+\/task-\d+)": task is not running\b/.exec(
      result
    )?.[1] ??
    /^Task: ([\w-]+\/task-\d+)\nStatus: (?:DONE|ERROR|FAILED|CANCELLED|CANCELED|STOPPED)\b/.exec(
      result
    )?.[1]
  )
}

export class ChildBackgroundSteps {
  private readonly steps = new Map<number | string, RunningStep>()
  private readonly daemons = new Set<number>()
  private readonly schedules = new Map<number, Schedule>()

  get size(): number {
    return this.steps.size
  }

  clear(): void {
    this.steps.clear()
    this.schedules.clear()
    this.daemons.clear()
  }

  observe(entry: TranscriptLine): void {
    if (entry.type === 'PLANNER_RESPONSE') {
      // schedule 参数和后续工具结果可能分两次读到，按并行调用在本轮的位置关联。
      this.schedules.clear()
      this.daemons.clear()
      const index = entry.step_index
      if (index !== undefined) {
        entry.tool_calls?.forEach((call, offset) => {
          if (unquoteTranscriptArg(call.args?.IsDaemon) === 'true') {
            this.daemons.add(index + offset + 1)
          }
          if (call.name === 'schedule') {
            this.schedules.set(index + offset + 1, {
              cron: Boolean(unquoteTranscriptArg(call.args?.CronExpression)),
              condition: unquoteTranscriptArg(call.args?.TimerCondition)
            })
          }
        })
      }
      return
    }
    const content = entry.content ?? ''
    if (entry.type === 'SYSTEM_MESSAGE') {
      this.observeMessage(content)
      return
    }
    const taskId = typeof entry.task_id === 'string' ? entry.task_id : undefined
    const index = entry.step_index ?? entry.step_id ?? entry.id ?? taskId
    if (entry.status === 'RUNNING') {
      const id =
        taskId ??
        /^Tool is running as a background task with task id: ([\w-]+\/task-\d+)/m.exec(content)?.[1]
      const key = index ?? id
      if (typeof key === 'number' || (typeof key === 'string' && key)) {
        const prior = this.steps.get(key)
        const schedule =
          (typeof key === 'number' ? this.schedules.get(key) : undefined) ??
          prior?.schedule ??
          (/^Task Description: Timer:/m.test(content) ? { cron: false, condition: '' } : undefined)
        if (schedule?.cron || (typeof key === 'number' && this.daemons.has(key))) {
          return
        }
        this.steps.set(key, { taskId: id ?? prior?.taskId, schedule })
      }
      return
    }
    if (!this.steps.size) {
      return
    }
    const terminal = TERMINAL_STEP.has(entry.status ?? '')
    if (terminal && (typeof index === 'number' || typeof index === 'string')) {
      this.steps.delete(index)
    }
    const result = entry.type === 'GENERIC' ? content.replace(TIMESTAMPS, '') : ''
    if (result.trim() === 'No background tasks are currently running.') {
      this.steps.clear()
      return
    }
    const settled =
      (terminal ? taskId : undefined) ??
      endedTaskId(result) ??
      (typeof entry.error === 'string' ? endedTaskId(entry.error) : undefined)
    if (settled) {
      for (const [key, step] of this.steps) {
        if (step.taskId === settled) {
          this.steps.delete(key)
        }
      }
    }
  }

  private observeMessage(content: string): void {
    const message =
      /^\[Message\] (?:timestamp=\S+ )?sender=(\S+) (?:priority=\S+ )?content=(.*)$/m.exec(content)
    if (!message || message[2].startsWith('Background command is still running')) {
      return
    }
    const [, sender, body] = message
    const finished =
      /^finished with result:/i.test(body) ||
      /^Task id "([^"]+)" (?:finished|was cancell?ed|failed)\b/.exec(body)?.[1] === sender
    for (const [key, { taskId, schedule }] of this.steps) {
      // 一次性 Timer 只发提示正文，命中条件时甚至没有自己的结束通知。
      if (
        schedule
          ? !schedule.cron &&
            (taskId === sender || schedule.condition === 'any' || schedule.condition === sender)
          : taskId === sender && finished
      ) {
        this.steps.delete(key)
      }
    }
  }
}
