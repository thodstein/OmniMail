/**
 * Real WYSIWYG Rich-Text Email Composer powered by TipTap (`@tiptap/react`).
 */

import React, { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Bold,
  Italic,
  Strikethrough,
  Quote,
  List,
  ListOrdered,
  Code,
  Link2,
  Undo2,
  Redo2,
  RemoveFormatting,
} from 'lucide-react';

interface RichTextComposeEditorProps {
  value: string;
  onChange: (plainText: string, html: string) => void;
  placeholder?: string;
}

export const RichTextComposeEditor: React.FC<RichTextComposeEditorProps> = ({
  value,
  onChange,
  placeholder = "Write your email here. Mention 'во вложении' or 'attached' without a file to test Pre-Send Guardrails...",
}) => {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: false,
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-indigo-400 underline',
          rel: 'noopener noreferrer nofollow',
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: value ? escapePlainToHtml(value) : '',
    editorProps: {
      attributes: {
        class:
          'prose prose-invert prose-sm max-w-none min-h-[190px] max-h-[340px] overflow-y-auto px-3 py-2.5 text-sm text-slate-200 outline-none font-sans leading-relaxed focus:outline-none',
        'aria-label': 'Email body editor',
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getText({ blockSeparator: '\n' }), ed.getHTML());
    },
  });

  // Sync external updates (AI drafts, snippets, reply prefill, tone coach)
  useEffect(() => {
    if (!editor) return;
    const currentPlain = editor.getText({ blockSeparator: '\n' }).trim();
    if (value.trim() !== currentPlain) {
      editor.commands.setContent(value ? escapePlainToHtml(value) : '', { emitUpdate: false });
    }
  }, [value, editor]);

  const handleSetLink = () => {
    if (!editor) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    const raw = window.prompt('Enter URL (https://...)', prev || 'https://');
    if (raw === null) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    if (!/^https?:\/\//i.test(trimmed) && !/^mailto:/i.test(trimmed)) return;
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
  };

  if (!editor) {
    return (
      <div className="min-h-[220px] rounded-lg border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-500">
        Loading editor...
      </div>
    );
  }

  const btnCls = (active: boolean) =>
    `p-1.5 rounded transition-colors ${
      active
        ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/40'
        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100 border border-transparent'
    }`;

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50 focus-within:border-indigo-500 overflow-hidden">
      <div className="flex items-center gap-0.5 flex-wrap px-2 py-1.5 border-b border-slate-800/80 bg-slate-900/60">
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={btnCls(editor.isActive('bold'))}
          title="Bold"
          aria-label="Bold"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={btnCls(editor.isActive('italic'))}
          title="Italic"
          aria-label="Italic"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={btnCls(editor.isActive('strike'))}
          title="Strikethrough"
          aria-label="Strikethrough"
        >
          <Strikethrough className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-slate-800 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={btnCls(editor.isActive('bulletList'))}
          title="Bullet list"
          aria-label="Bullet list"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={btnCls(editor.isActive('orderedList'))}
          title="Ordered list"
          aria-label="Ordered list"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={btnCls(editor.isActive('blockquote'))}
          title="Quote"
          aria-label="Quote"
        >
          <Quote className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          className={btnCls(editor.isActive('codeBlock'))}
          title="Code block"
          aria-label="Code block"
        >
          <Code className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleSetLink}
          className={btnCls(editor.isActive('link'))}
          title="Insert link"
          aria-label="Insert link"
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-slate-800 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          className={btnCls(false)}
          title="Clear formatting"
          aria-label="Clear formatting"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          className={`${btnCls(false)} disabled:opacity-30`}
          title="Undo"
          aria-label="Undo"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          className={`${btnCls(false)} disabled:opacity-30`}
          title="Redo"
          aria-label="Redo"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
};

function escapePlainToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`)
    .join('');
}
