import React, { useState } from 'react';
import { Kanban, Plus, Trash2, ArrowRight, ArrowLeft, Mail, CheckCircle2, Clock, Download, Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import { MailTask } from '../types/mail';
import { computeTaskStats, exportTasksToMarkdown } from '../logic/aliasAndExport';
import { triggerTextDownload } from '../logic/emlExporter';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { CalendarEventItem } from '../logic/icsParser';
import { findCalendarOverlaps } from '../logic/scheduleAndDigest';

interface TaskFocusPlan {
  focusHeadline: string;
  orderedIds: string[];
  quickWins: string[];
  riskNote: string;
}

interface DeadlineConflictReport {
  status: 'clear' | 'warning' | 'conflict';
  summary: string;
  conflicts: Array<{ items: string; risk: string; suggestion: string }>;
  recommendedAction: string;
}

interface TaskBoardViewProps {
  tasks: MailTask[];
  calendarEvents?: CalendarEventItem[];
  privacyMode?: PrivacyGateMode;
  onAddTask: (task: Omit<MailTask, 'id' | 'createdAt'>) => void;
  onUpdateStatus: (taskId: string, status: MailTask['status']) => void;
  onDeleteTask: (taskId: string) => void;
  onOpenEmail?: (emailId: string) => void;
}

const COLUMNS: Array<{ id: MailTask['status']; title: string; accent: string }> = [
  { id: 'todo', title: 'To Do', accent: 'border-amber-500/40' },
  { id: 'in_progress', title: 'In Progress', accent: 'border-indigo-500/40' },
  { id: 'done', title: 'Done', accent: 'border-emerald-500/40' },
];

export const TaskBoardView: React.FC<TaskBoardViewProps> = ({
  tasks,
  calendarEvents = [],
  privacyMode = 'PiiRedactedCloud',
  onAddTask,
  onUpdateStatus,
  onDeleteTask,
  onOpenEmail,
}) => {
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState('');
  const [priority, setPriority] = useState<MailTask['priority']>('medium');
  const [priorityFilter, setPriorityFilter] = useState<'all' | MailTask['priority']>('all');
  const [aiLoading, setAiLoading] = useState(false);
  const [conflictLoading, setConflictLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [focusPlan, setFocusPlan] = useState<TaskFocusPlan | null>(null);
  const [conflictReport, setConflictReport] = useState<DeadlineConflictReport | null>(null);

  const stats = computeTaskStats(tasks);
  const visibleTasks = priorityFilter === 'all' ? tasks : tasks.filter((t) => t.priority === priorityFilter);
  const calendarOverlaps = findCalendarOverlaps(calendarEvents);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddTask({
      title: title.trim(),
      deadline: deadline.trim() || undefined,
      priority,
      status: 'todo',
    });
    setTitle('');
    setDeadline('');
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 overflow-hidden select-none">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Kanban className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">Email Action Board (Kanban)</h2>
            <p className="text-xs text-slate-400">
              Track follow-ups and tasks extracted from emails via AI Action Items or added manually.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="text-xs font-mono text-slate-400 mr-1">
            {stats.open} open · {stats.completionPct}% done
          </div>
          <button
            onClick={() => {
              const md = exportTasksToMarkdown(tasks);
              triggerTextDownload('omnimail_tasks.md', md, 'text/markdown;charset=utf-8');
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium"
            title="Export Kanban board as Markdown checklist"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export .md</span>
          </button>
          <button
            disabled={conflictLoading || (stats.open === 0 && calendarEvents.length === 0)}
            onClick={async () => {
              setConflictLoading(true);
              setAiError(null);
              try {
                const openText = tasks
                  .filter((t) => t.status !== 'done')
                  .map((t) => `TASK [${t.priority}] "${t.title}" | Due: ${t.deadline || 'unspecified'} | Status: ${t.status}`)
                  .join('\n');
                const eventText = calendarEvents
                  .map((ev) => `EVENT [${ev.type}] "${ev.title}" | When: ${ev.dateLabel}${ev.startIso ? ` (${ev.startIso}, ${ev.durationMinutes || 60}m)` : ''} | RSVP: ${ev.rsvp || 'pending'}`)
                  .join('\n');
                const combined = [openText, eventText].filter(Boolean).join('\n\n');
                const res = await runAiTask<DeadlineConflictReport>(
                  'detect_deadline_conflicts',
                  { text: combined },
                  privacyMode
                );
                if (res.data) setConflictReport(res.data);
              } catch (err: unknown) {
                setAiError(err instanceof Error ? err.message : 'Conflict audit failed.');
              } finally {
                setConflictLoading(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 disabled:opacity-50 text-amber-200 text-xs font-semibold"
            title="Check overlapping calendar events and task deadlines with AI"
          >
            {conflictLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            <span>AI Conflicts</span>
          </button>
          <button
            disabled={aiLoading || stats.open === 0}
            onClick={async () => {
              setAiLoading(true);
              setAiError(null);
              try {
                const openText = tasks
                  .filter((t) => t.status !== 'done')
                  .map((t) => `[ID: ${t.id}] "${t.title}" | Priority: ${t.priority} | Due: ${t.deadline || 'none'} | Status: ${t.status}`)
                  .join('\n');
                const res = await runAiTask<TaskFocusPlan>('prioritize_tasks', { text: openText }, privacyMode);
                if (res.data) setFocusPlan(res.data);
              } catch (err: unknown) {
                setAiError(err instanceof Error ? err.message : 'AI prioritization failed.');
              } finally {
                setAiLoading(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>AI Focus Plan</span>
          </button>
        </div>
      </div>

      {/* Progress & Filter Bar */}
      <div className="px-6 py-2 bg-slate-950/80 border-b border-slate-800/60 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 mr-1">Filter:</span>
          {(['all', 'high', 'medium', 'low'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPriorityFilter(p)}
              className={`px-2 py-0.5 rounded capitalize border transition-colors ${
                priorityFilter === p
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 min-w-[180px]">
          <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${stats.completionPct}%` }} />
          </div>
          <span className="text-[10px] font-mono text-emerald-300">{stats.completionPct}%</span>
        </div>
      </div>

      {aiError && (
        <div className="mx-6 mt-3 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{aiError}</span>
        </div>
      )}

      {calendarOverlaps.length > 0 && (
        <div className="mx-6 mt-3 p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong>{calendarOverlaps.length} calendar overlap(s):</strong>{' '}
            {calendarOverlaps
              .slice(0, 2)
              .map((o) => `"${o.firstTitle}" & "${o.secondTitle}" (${o.overlapMinutes}m)`)
              .join(' · ')}
          </span>
        </div>
      )}

      {conflictReport && (
        <div
          className={`mx-6 mt-3 p-3.5 rounded-xl border text-xs space-y-2 select-text ${
            conflictReport.status === 'conflict'
              ? 'bg-red-950/30 border-red-500/40'
              : conflictReport.status === 'warning'
              ? 'bg-amber-950/30 border-amber-500/40'
              : 'bg-emerald-950/30 border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100 flex items-center gap-1.5">
              <AlertTriangle
                className={`w-3.5 h-3.5 ${
                  conflictReport.status === 'conflict'
                    ? 'text-red-400'
                    : conflictReport.status === 'warning'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              />
              <span className="uppercase font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950/70 border border-slate-700">
                {conflictReport.status}
              </span>
              <span>{conflictReport.summary}</span>
            </span>
            <button onClick={() => setConflictReport(null)} className="text-[11px] text-slate-400 hover:text-slate-200 shrink-0">
              Dismiss
            </button>
          </div>
          {conflictReport.conflicts.length > 0 && (
            <div className="space-y-1.5">
              {conflictReport.conflicts.map((c, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-slate-950/60 border border-slate-800 text-[11px]">
                  <div className="font-semibold text-slate-200">{c.items}</div>
                  <div className="text-amber-200">{c.risk}</div>
                  <div className="text-emerald-300">Tip: {c.suggestion}</div>
                </div>
              ))}
            </div>
          )}
          {conflictReport.recommendedAction && (
            <div className="text-[11px] text-indigo-200">
              <strong>Next step:</strong> {conflictReport.recommendedAction}
            </div>
          )}
        </div>
      )}

      {focusPlan && (
        <div className="mx-6 mt-3 p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/35 text-xs space-y-2 select-text">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-indigo-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>{focusPlan.focusHeadline}</span>
            </span>
            <button onClick={() => setFocusPlan(null)} className="text-[11px] text-slate-400 hover:text-slate-200">
              Dismiss
            </button>
          </div>
          {focusPlan.quickWins.length > 0 && (
            <div className="text-[11px] text-emerald-200">
              <strong>Quick wins:</strong> {focusPlan.quickWins.join(' · ')}
            </div>
          )}
          {focusPlan.riskNote && (
            <div className="text-[11px] text-amber-200">
              <strong>Risk watch:</strong> {focusPlan.riskNote}
            </div>
          )}
        </div>
      )}

      {/* Quick add bar */}
      <form onSubmit={handleCreate} className="px-6 py-3 border-b border-slate-800/70 bg-slate-950 flex items-center gap-2 flex-wrap">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a new action item..."
          className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
        />
        <input
          type="text"
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
          placeholder="Due date (optional)"
          className="w-40 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as MailTask['priority'])}
          className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none"
        >
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <button
          type="submit"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Task</span>
        </button>
      </form>

      {/* Columns */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 min-h-full">
          {COLUMNS.map((col) => {
            const colTasks = visibleTasks.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                className={`rounded-xl border ${col.accent} bg-slate-900/50 p-3 flex flex-col gap-3`}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">{col.title}</span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                    {colTasks.length}
                  </span>
                </div>

                {colTasks.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
                    No tasks here
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((task) => (
                      <div
                        key={task.id}
                        className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2 select-text"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={`text-xs font-medium leading-snug ${task.status === 'done' ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                            {task.title}
                          </span>
                          <button
                            onClick={() => onDeleteTask(task.id)}
                            className="p-0.5 text-slate-600 hover:text-red-400 shrink-0"
                            title="Delete task"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-[10px]">
                          <span className={`uppercase font-semibold px-1.5 py-0.5 rounded ${
                            task.priority === 'high'
                              ? 'bg-red-500/15 text-red-300'
                              : task.priority === 'medium'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}>
                            {task.priority}
                          </span>
                          {task.deadline && (
                            <span className="flex items-center gap-1 text-slate-400">
                              <Clock className="w-3 h-3" />
                              {task.deadline}
                            </span>
                          )}
                          {task.owner && (
                            <span className="text-slate-400">{task.owner}</span>
                          )}
                        </div>

                        {task.sourceEmailId && onOpenEmail && (
                          <button
                            onClick={() => onOpenEmail(task.sourceEmailId!)}
                            className="flex items-center gap-1 text-[10px] text-indigo-400 hover:text-indigo-300 truncate max-w-full"
                          >
                            <Mail className="w-3 h-3 shrink-0" />
                            <span className="truncate">{task.sourceSubject || 'Open source email'}</span>
                          </button>
                        )}

                        <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between gap-1">
                          {col.id !== 'todo' ? (
                            <button
                              onClick={() => onUpdateStatus(task.id, col.id === 'done' ? 'in_progress' : 'todo')}
                              className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300"
                            >
                              <ArrowLeft className="w-3 h-3" />
                              <span>Back</span>
                            </button>
                          ) : <span />}

                          {col.id !== 'done' ? (
                            <button
                              onClick={() => onUpdateStatus(task.id, col.id === 'todo' ? 'in_progress' : 'done')}
                              className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300"
                            >
                              {col.id === 'in_progress' ? <CheckCircle2 className="w-3 h-3" /> : <ArrowRight className="w-3 h-3" />}
                              <span>{col.id === 'todo' ? 'Start' : 'Done'}</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Completed
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
