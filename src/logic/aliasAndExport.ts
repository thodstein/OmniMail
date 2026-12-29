/**
 * Pure utilities for Task Board Markdown export & metrics,
 * Alias Shield JSON backup, and fast snippet searching.
 */

import { MailTask, PrivacyAlias, QuickSnippet } from '../types/mail.ts';

export interface TaskBoardStats {
  total: number;
  open: number;
  inProgress: number;
  done: number;
  highPriorityOpen: number;
  completionPct: number;
}

/**
 * Computes completion percentage and priority counts for the Kanban task board.
 */
export function computeTaskStats(tasks: MailTask[]): TaskBoardStats {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const inProgress = tasks.filter((t) => t.status === 'in_progress').length;
  const open = total - done;
  const highPriorityOpen = tasks.filter((t) => t.status !== 'done' && t.priority === 'high').length;
  const completionPct = total > 0 ? Math.round((done / total) * 100) : 0;

  return { total, open, inProgress, done, highPriorityOpen, completionPct };
}

/**
 * Exports Kanban tasks as a GitHub-Flavored Markdown checklist for Notion/Obsidian/GitHub.
 */
export function exportTasksToMarkdown(tasks: MailTask[]): string {
  const stats = computeTaskStats(tasks);
  const lines: string[] = [
    '# OmniMail Action Board Export',
    `> Open: ${stats.open} | In Progress: ${stats.inProgress} | Completed: ${stats.done} (${stats.completionPct}%)`,
    '',
  ];

  const sections: Array<{ title: string; status: MailTask['status']; mark: string }> = [
    { title: 'To Do', status: 'todo', mark: ' ' },
    { title: 'In Progress', status: 'in_progress', mark: ' ' },
    { title: 'Done', status: 'done', mark: 'x' },
  ];

  for (const sec of sections) {
    const items = tasks.filter((t) => t.status === sec.status);
    lines.push(`## ${sec.title} (${items.length})`);
    if (items.length === 0) {
      lines.push('_None_');
    } else {
      for (const item of items) {
        const meta: string[] = [`priority:${item.priority}`];
        if (item.deadline) meta.push(`due:${item.deadline}`);
        if (item.owner) meta.push(`owner:${item.owner}`);
        if (item.sourceSubject) meta.push(`from:"${item.sourceSubject}"`);
        lines.push(`- [${sec.mark}] ${item.title} (${meta.join(' · ')})`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Exports the Alias Shield registry into a structured JSON backup payload.
 */
export function exportAliasesToJson(aliases: PrivacyAlias[]): string {
  const activeCount = aliases.filter((a) => a.active).length;
  const pausedCount = aliases.length - activeCount;
  return JSON.stringify(
    {
      schema: 'omnimail.aliases.v1',
      exportedAt: new Date().toISOString(),
      summary: { total: aliases.length, active: activeCount, paused: pausedCount },
      aliases,
    },
    null,
    2
  );
}

/**
 * Filters quick reply snippets by name, slash shortcut, category, or body text.
 */
export function filterSnippets(snippets: QuickSnippet[], query: string): QuickSnippet[] {
  const q = query.trim().toLowerCase();
  if (!q) return snippets;
  return snippets.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.shortcut.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      s.body.toLowerCase().includes(q)
  );
}
