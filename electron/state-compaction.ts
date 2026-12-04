/**
 * State compaction keeps the autonomous director's history bounded.
 *
 * Active tasks are never trimmed: their prompt, logs, changes and results may
 * still be needed to resume, review or repair a running workflow. Completed or
 * failed tasks keep their record and recent evidence, but oversized payloads
 * (embedded prompts, duplicated console output, diff previews) are capped.
 */

export const STATE_LIMITS = {
  taskLogs: 300,
  logChars: 2000,
  taskHistory: 100,
  taskChanges: 150,
  changePreview: 2000,
  taskResults: 100,
  resultDetail: 4000,
  // The beginning of a prompt carries the request; the tail is usually repeated
  // boilerplate, so truncation keeps the informative part and records the cut.
  promptChars: 20000,
  chatMessages: 3000,
  chatChars: 20000,
  tasks: 1000,
} as const;

type JsonRecord = Record<string, any>;

function limitText(value: unknown, max: number): unknown {
  if (typeof value !== 'string' || value.length <= max) return value;
  return `${value.slice(0, max)}\n…[${value.length - max} karakter kırpıldı]`;
}

function activeTaskIds(state: JsonRecord): Set<string> {
  const ids = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === 'string' && value) ids.add(value);
  };
  add(state.workflow?.taskId);
  const stages = state.automatic?.stages;
  if (Array.isArray(stages)) add(stages[state.automatic?.current]?.taskId);
  for (const session of Object.values(state.projectWork ?? {}) as JsonRecord[]) {
    add(session.workflow?.taskId);
    add(session.automatic?.stages?.[session.automatic.current]?.taskId);
  }
  for (const task of state.tasks ?? []) {
    if (!['Completed', 'Failed'].includes(task?.status)) add(task?.id);
  }
  return ids;
}

export function compactState<T extends JsonRecord>(state: T): T {
  if (!Array.isArray(state.tasks)) return state;
  const protectedIds = activeTaskIds(state);

  for (const task of state.tasks as JsonRecord[]) {
    if (protectedIds.has(task.id)) continue;

    task.prompt = limitText(task.prompt, STATE_LIMITS.promptChars);

    if (Array.isArray(task.logs)) {
      if (task.logs.length > STATE_LIMITS.taskLogs) task.logs = task.logs.slice(-STATE_LIMITS.taskLogs);
      for (const log of task.logs) log.text = limitText(log?.text, STATE_LIMITS.logChars);
    }

    if (Array.isArray(task.history) && task.history.length > STATE_LIMITS.taskHistory) {
      task.history = task.history.slice(-STATE_LIMITS.taskHistory);
    }

    if (Array.isArray(task.changes)) {
      if (task.changes.length > STATE_LIMITS.taskChanges) {
        task.changes = task.changes.slice(-STATE_LIMITS.taskChanges);
      }
      for (const change of task.changes) {
        change.preview = limitText(change?.preview, STATE_LIMITS.changePreview);
      }
    }

    if (Array.isArray(task.results)) {
      if (task.results.length > STATE_LIMITS.taskResults) {
        task.results = task.results.slice(-STATE_LIMITS.taskResults);
      }
      for (const result of task.results) {
        result.detail = limitText(result?.detail, STATE_LIMITS.resultDetail);
      }
    }
  }

  const tasks = state.tasks as JsonRecord[];
  if (tasks.length > STATE_LIMITS.tasks) {
    const newest = tasks.slice(0, STATE_LIMITS.tasks);
    const referenced = tasks.slice(STATE_LIMITS.tasks).filter(task => protectedIds.has(task.id));
    (state as JsonRecord).tasks = [...newest, ...referenced];
  }

  if (Array.isArray(state.chat)) {
    const chat = state.chat as JsonRecord[];
    if (chat.length > STATE_LIMITS.chatMessages) {
      (state as JsonRecord).chat = chat.slice(-STATE_LIMITS.chatMessages);
    }
    for (const message of chat) {
      message.text = limitText(message?.text, STATE_LIMITS.chatChars);
    }
  }

  return state;
}
