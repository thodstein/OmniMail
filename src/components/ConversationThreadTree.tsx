import React from 'react';
import { EmailMessage } from '../types/mail';
import { buildJwzThreads, ThreadNode } from '../logic/jwzThreading';
import { GitBranch, Sparkles } from 'lucide-react';

interface ConversationThreadTreeProps {
  currentEmail: EmailMessage;
  allEmails: EmailMessage[];
  onSelectEmail: (emailId: string) => void;
  onCatchUpThread?: () => void;
}

export const ConversationThreadTree: React.FC<ConversationThreadTreeProps> = ({
  currentEmail,
  allEmails,
  onSelectEmail,
  onCatchUpThread,
}) => {
  // Find all messages in the same thread
  const threadEmails = allEmails.filter(
    (m) => m.threadId === currentEmail.threadId
  );

  if (threadEmails.length <= 1) {
    return null;
  }

  // Build JWZ thread hierarchy
  const threadGroups = buildJwzThreads(threadEmails);
  const activeGroup = threadGroups[0];

  const renderNode = (node: ThreadNode, isLast: boolean) => {
    const isCurrent = node.message.id === currentEmail.id;

    return (
      <div key={node.message.id} className="relative">
        <div
          onClick={() => onSelectEmail(node.message.id)}
          className={`group flex items-start gap-2.5 p-2 rounded-lg cursor-pointer transition-all border ${
            isCurrent
              ? 'bg-indigo-950/60 border-indigo-500/60 shadow-sm'
              : 'bg-slate-900/40 border-slate-800/60 hover:bg-slate-900 hover:border-slate-700'
          }`}
        >
          {/* Connector & Avatar */}
          <div className="flex flex-col items-center shrink-0 mt-0.5">
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${
                isCurrent
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-800 text-slate-300 group-hover:bg-slate-700'
              }`}
            >
              {node.message.from.name.slice(0, 1)}
            </div>
          </div>

          {/* Details */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-semibold truncate ${
                isCurrent ? 'text-indigo-200' : 'text-slate-200'
              }`}>
                {node.message.from.name}
              </span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {new Date(node.message.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>

            <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5 font-sans">
              {node.message.previewSnippet || node.message.bodyPlain.slice(0, 80)}
            </p>
          </div>

          {isCurrent && (
            <span className="text-[9px] font-mono font-medium px-1.5 py-0.5 rounded bg-indigo-900 text-indigo-300 border border-indigo-700/50 shrink-0 self-center">
              Active
            </span>
          )}
        </div>

        {/* Nested replies */}
        {node.replies && node.replies.length > 0 && (
          <div className="pl-5 ml-3 border-l border-slate-800 space-y-1.5 mt-1.5">
            {node.replies.map((reply, idx) =>
              renderNode(reply, idx === node.replies.length - 1)
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mb-4 p-3 rounded-xl bg-slate-900/50 border border-slate-800/80 space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-400 pb-1.5 border-b border-slate-800/60">
        <div className="flex items-center gap-1.5 font-medium text-slate-300">
          <GitBranch className="w-3.5 h-3.5 text-indigo-400" />
          <span>JWZ Conversation Hierarchy ({threadEmails.length} messages)</span>
        </div>
        <div className="flex items-center gap-2">
          {onCatchUpThread && (
            <button
              onClick={onCatchUpThread}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-300 text-[10px] font-semibold transition-colors"
              title="Summarize the entire thread chronologically with AI"
            >
              <Sparkles className="w-3 h-3" />
              <span>AI Catch-Up</span>
            </button>
          )}
          <span className="text-[10px] font-mono text-slate-500">
            Jamie Zawinski Tree
          </span>
        </div>
      </div>

      <div className="space-y-1.5 pt-1">
        {activeGroup && renderNode(activeGroup.rootNode, true)}
      </div>
    </div>
  );
};
