import React from 'react';
import { formatTabDomain } from '@/utils/urlFilter';
import { type ChatShortcut } from '@/services/chat/chatPresets';
import { ArrowUpRight, Moon, Pin, Pencil, Trash2, X } from 'lucide-react';
import { ChatBrandIcon } from './ChatBrandIcon';

interface ChatTileCardProps {
  shortcut: ChatShortcut;
  matchedTab?: chrome.tabs.Tab;
  isDragging: boolean;
  isDragOver: boolean;
  onTogglePinOrOpen: () => void;
  onFocusTab: () => void;
  onCloseTab: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
}

export const ChatTileCard: React.FC<ChatTileCardProps> = ({
  shortcut,
  matchedTab,
  isDragging,
  isDragOver,
  onTogglePinOrOpen,
  onFocusTab,
  onCloseTab,
  onEdit,
  onDelete,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}) => {
  const isOpen = Boolean(matchedTab?.id);
  const isPinned = Boolean(matchedTab?.pinned);
  const isSleeping = Boolean(
    matchedTab &&
      (matchedTab.discarded ||
        matchedTab.url?.includes('/suspended.html') ||
        matchedTab.pendingUrl?.includes('/suspended.html'))
  );

  const domain = React.useMemo(() => formatTabDomain(shortcut.url), [shortcut.url]);
  const actionHint = isPinned
    ? 'Click to unpin'
    : isOpen
    ? 'Click to pin'
    : 'Click to open & pin';

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onClick={onTogglePinOrOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onTogglePinOrOpen();
        }
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      title={`${shortcut.title} (${domain}) — ${actionHint}`}
      className={`chat-speed-tile group relative rounded-xl border px-3 py-2.5 transition-all cursor-pointer select-none flex items-center gap-2.5 min-w-0 ${
        isDragging
          ? 'opacity-40 scale-[0.98]'
          : isDragOver
          ? 'border-blue-500 bg-blue-500/10 shadow-md'
          : isPinned
          ? 'chat-speed-tile-pinned border-blue-500/60 bg-slate-900 shadow-md'
          : isOpen
          ? 'border-emerald-500/35 bg-slate-900/90 hover:border-emerald-500/60'
          : 'border-slate-800/90 bg-slate-950/55 hover:bg-slate-900/90 hover:border-slate-700'
      }`}
    >
      {/* Floating Hover Edit/Delete Pill */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="hidden group-hover:flex items-center gap-0.5 absolute -top-2.5 right-2 z-20 px-1 py-0.5 rounded-lg bg-slate-900 border border-slate-700 shadow-lg"
      >
        <button
          type="button"
          onClick={onEdit}
          className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          title="Edit site"
        >
          <Pencil className="w-2.5 h-2.5" />
        </button>

        <button
          type="button"
          onClick={onDelete}
          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
          title="Remove from Speed Dial"
        >
          <Trash2 className="w-2.5 h-2.5" />
        </button>
      </div>

      {/* Left: Neutral Website Favicon Container + Corner Status Badge */}
      <div className="relative flex-shrink-0">
        <div className="chat-favicon-box w-9 h-9 rounded-xl border bg-slate-800/75 border-slate-700/70 flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
          <ChatBrandIcon
            emoji={shortcut.emoji}
            url={shortcut.url}
            cachedFavIconUrl={shortcut.favIconUrl}
            liveFavIconUrl={matchedTab?.favIconUrl}
          />
        </div>

        {isPinned ? (
          <span
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shadow ring-2 ring-slate-900"
            title="Pinned on tab strip"
          >
            <Pin className="w-2.5 h-2.5" />
          </span>
        ) : isOpen ? (
          <span
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900"
            title="Open on tab strip (unpinned)"
          />
        ) : null}
      </div>

      {/* Middle: Full-Width Unobstructed Title + Status/Domain Line */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-slate-100 truncate">
            {shortcut.title}
          </span>

          {isSleeping && (
            <span
              className="tab-sleeping-badge inline-flex items-center px-1 py-0.5 rounded text-[10px] bg-sky-500/10 text-sky-300 border border-sky-500/20 flex-shrink-0"
              title="Tab is sleeping in Memory Saver"
            >
              <Moon className="w-2.5 h-2.5" />
            </span>
          )}
        </div>

        <div className="mt-0.5 text-[11px] leading-tight">
          <span className="block group-hover:hidden truncate">
            {isPinned ? (
              <span className="text-blue-400 font-semibold">Pinned</span>
            ) : isOpen ? (
              <span className="text-emerald-400 font-semibold">Open</span>
            ) : (
              <span className="font-mono text-slate-500">{domain || shortcut.url}</span>
            )}
            {(isPinned || isOpen) && domain && (
              <span className="font-mono text-slate-500"> · {domain}</span>
            )}
          </span>
          <span className="hidden group-hover:block text-blue-400 font-medium truncate">
            {actionHint}
          </span>
        </div>
      </div>

      {/* Right: Focus (↗) & Close (×) when Open */}
      {isOpen && (
        <div
          className="flex items-center gap-0.5 flex-shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onFocusTab}
            className="p-1 rounded-md text-slate-400 hover:text-blue-400 hover:bg-blue-500/15 transition cursor-pointer"
            title="Switch to open tab"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onCloseTab}
            className="p-1 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
            title="Close tab from tab strip"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
