import React from 'react';
import { type ChatShortcut } from '@/services/chat/chatPresets';
import { LayoutGrid, Plus } from 'lucide-react';
import { ChatTileCard } from './ChatTileCard';

interface ChatCustomBarProps {
  items: ChatShortcut[];
  matchedByShortcutId: Map<string, chrome.tabs.Tab | undefined>;
  draggingId: string | null;
  dragOverId: string | null;
  onAddCustom: () => void;
  onTogglePinOrOpen: (shortcut: ChatShortcut, matchedTab?: chrome.tabs.Tab) => void;
  onFocusTab: (matchedTab?: chrome.tabs.Tab) => void;
  onCloseTab: (matchedTab?: chrome.tabs.Tab) => void;
  onEdit: (shortcut: ChatShortcut) => void;
  onDelete: (shortcutId: string) => void;
  onDragStartTile: (e: React.DragEvent, shortcutId: string) => void;
  onDragEndTile: () => void;
  onDragOverTile: (e: React.DragEvent, shortcutId: string) => void;
  onDragLeaveTile: (shortcutId: string) => void;
  onDropOnTile: (e: React.DragEvent, targetShortcutId: string) => void;
  onDropOnEmptyBar: (sourceId: string) => void;
}

export const ChatCustomBar: React.FC<ChatCustomBarProps> = ({
  items,
  matchedByShortcutId,
  draggingId,
  dragOverId,
  onAddCustom,
  onTogglePinOrOpen,
  onFocusTab,
  onCloseTab,
  onEdit,
  onDelete,
  onDragStartTile,
  onDragEndTile,
  onDragOverTile,
  onDragLeaveTile,
  onDropOnTile,
  onDropOnEmptyBar,
}) => {
  const [isBarDragOver, setIsBarDragOver] = React.useState(false);

  if (items.length === 0) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (!isBarDragOver) setIsBarDragOver(true);
        }}
        onDragLeave={() => setIsBarDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsBarDragOver(false);
          const sourceId = draggingId || e.dataTransfer.getData('text/plain');
          if (sourceId) onDropOnEmptyBar(sourceId);
        }}
        className={`tab-manager-card bg-slate-900 border rounded-xl px-3.5 py-1.5 shadow-sm flex items-center justify-between gap-3 transition ${
          isBarDragOver ? 'border-blue-500 ring-1 ring-blue-500/40' : 'border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <LayoutGrid className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <h3 className="text-sm font-semibold text-slate-100 flex-shrink-0">Custom</h3>
          <span className="text-xs text-slate-400 font-medium flex-shrink-0">(0)</span>
          <span className="hidden sm:inline text-slate-600 flex-shrink-0">•</span>
          <span className="hidden sm:inline text-xs text-slate-400 truncate">
            Add your own favorite sites for 1-click tab-strip pinning across all Spaces
          </span>
        </div>

        <button
          type="button"
          onClick={onAddCustom}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-white border border-slate-700/70 transition cursor-pointer flex-shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-blue-400" />
          <span>Add</span>
        </button>
      </div>
    );
  }

  return (
    <div className="tab-manager-card bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80 mb-2.5">
        <div className="flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-slate-100">Custom</h3>
          <span className="text-xs text-slate-400 font-medium">({items.length})</span>
        </div>

        <button
          type="button"
          onClick={onAddCustom}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-white border border-slate-700/70 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-blue-400" />
          <span>Add</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {items.map((shortcut) => {
          const matchedTab = matchedByShortcutId.get(shortcut.id);
          return (
            <ChatTileCard
              key={shortcut.id}
              shortcut={shortcut}
              matchedTab={matchedTab}
              isDragging={draggingId === shortcut.id}
              isDragOver={dragOverId === shortcut.id && draggingId !== shortcut.id}
              onTogglePinOrOpen={() => onTogglePinOrOpen(shortcut, matchedTab)}
              onFocusTab={() => onFocusTab(matchedTab)}
              onCloseTab={() => onCloseTab(matchedTab)}
              onEdit={() => onEdit(shortcut)}
              onDelete={() => onDelete(shortcut.id)}
              onDragStart={(e) => onDragStartTile(e, shortcut.id)}
              onDragEnd={onDragEndTile}
              onDragOver={(e) => onDragOverTile(e, shortcut.id)}
              onDragLeave={() => onDragLeaveTile(shortcut.id)}
              onDrop={(e) => onDropOnTile(e, shortcut.id)}
            />
          );
        })}
      </div>
    </div>
  );
};
