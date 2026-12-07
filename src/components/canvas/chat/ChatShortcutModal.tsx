import React from 'react';
import { extractDomain } from '@/utils/urlFilter';
import {
  inferPresetFromUrl,
  type ChatCategory,
  type ChatShortcut,
} from '@/services/chat/chatPresets';
import { MessageSquarePlus, X } from 'lucide-react';

export interface ChatModalState {
  isOpen: boolean;
  mode: 'add' | 'edit';
  editingId?: string;
  title: string;
  url: string;
  category: ChatCategory;
  emoji: string;
  error?: string;
}

interface ChatShortcutModalProps {
  modal: ChatModalState;
  onChange: React.Dispatch<React.SetStateAction<ChatModalState>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function createEmptyChatModal(category: ChatCategory = 'custom'): ChatModalState {
  return {
    isOpen: true,
    mode: 'add',
    title: '',
    url: '',
    category,
    emoji: '',
  };
}

export function createEditChatModal(shortcut: ChatShortcut): ChatModalState {
  return {
    isOpen: true,
    mode: 'edit',
    editingId: shortcut.id,
    title: shortcut.title,
    url: shortcut.url,
    category: shortcut.category,
    emoji: shortcut.emoji || '',
  };
}

export const ChatShortcutModal: React.FC<ChatShortcutModalProps> = ({
  modal,
  onChange,
  onClose,
  onSubmit,
}) => {
  if (!modal.isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
        className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-5 h-5 text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {modal.mode === 'add' ? 'Add Speed Dial Site' : 'Edit Speed Dial Site'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Website URL
            </label>
            <input
              type="text"
              required
              autoFocus
              value={modal.url}
              onChange={(e) => {
                const val = e.target.value;
                const inferred = inferPresetFromUrl(val);
                const fallbackTitle = val.includes('.') ? extractDomain(val) : '';
                onChange((prev) => ({
                  ...prev,
                  url: val,
                  title: prev.title || inferred.suggestedTitle || fallbackTitle,
                  category:
                    prev.mode === 'add' && inferred.suggestedCategory
                      ? inferred.suggestedCategory
                      : prev.category,
                  error: undefined,
                }));
              }}
              placeholder="https://notebooklm.google.com or poe.com"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-[1fr_90px] gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={modal.title}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, title: e.target.value, error: undefined }))
                }
                placeholder="e.g. NotebookLM, Poe, Signal"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Emoji (Opt)
              </label>
              <input
                type="text"
                maxLength={4}
                value={modal.emoji}
                onChange={(e) => onChange((prev) => ({ ...prev, emoji: e.target.value }))}
                placeholder="Favicon"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-xs text-center text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'custom', label: 'Custom' },
                  { id: 'ai', label: 'AI Assistants' },
                  { id: 'messaging', label: 'Chats & Messaging' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange((prev) => ({ ...prev, category: opt.id }))}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold border transition cursor-pointer truncate ${
                    modal.category === opt.id
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {modal.error && (
            <p className="text-xs text-rose-400 font-medium">{modal.error}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!modal.url.trim()}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 transition cursor-pointer"
            >
              {modal.mode === 'add' ? 'Add Site' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
