import React from 'react';
import { useUIStore } from '@/store/uiStore';
import { useUserSettings } from '@/hooks/useUserSettings';
import { getHostWindowId } from '@/utils/chromeWindow';
import { isValidWebFavicon } from '@/utils/urlFilter';
import { type ChatCategory, type ChatShortcut } from '@/services/chat/chatPresets';
import {
  addChatShortcut,
  cacheChatShortcutFavicon,
  closeChatTab,
  deleteChatShortcut,
  focusChatTab,
  matchShortcutsToWindowTabs,
  moveChatShortcutToCategory,
  reorderChatShortcuts,
  resetDefaultChatShortcuts,
  subscribeChatShortcuts,
  subscribeWindowChatTabBindings,
  toggleChatShortcutTab,
  updateChatShortcut,
  type WindowChatTabBindings,
} from '@/services/chat/chatShortcuts';
import { ArrowLeft, Bot, Clock, MessageCircle, Pin, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { ChatCustomBar } from './chat/ChatCustomBar';
import { ChatTileCard } from './chat/ChatTileCard';
import {
  ChatShortcutModal,
  createEditChatModal,
  createEmptyChatModal,
  type ChatModalState,
} from './chat/ChatShortcutModal';
import { formatCountdownBadge, useChatIdleReturn } from './chat/useChatIdleReturn';

const CLOSED_MODAL: ChatModalState = {
  isOpen: false,
  mode: 'add',
  title: '',
  url: '',
  category: 'custom',
  emoji: '',
};

export const ChatView: React.FC = () => {
  const { searchQuery, setActiveView } = useUIStore();
  const { chatAutoReturnSeconds } = useUserSettings();
  const [shortcuts, setShortcuts] = React.useState<ChatShortcut[]>([]);
  const [hostWindowId, setHostWindowId] = React.useState<number | null>(null);
  const [windowTabs, setWindowTabs] = React.useState<chrome.tabs.Tab[]>([]);
  const [tabBindings, setTabBindings] = React.useState<WindowChatTabBindings>({});
  const [modal, setModal] = React.useState<ChatModalState>(CLOSED_MODAL);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [dragOverId, setDragOverId] = React.useState<string | null>(null);

  const { remainingSeconds, recordActivity } = useChatIdleReturn({
    configuredSeconds: chatAutoReturnSeconds ?? 30,
    isPaused: modal.isOpen || confirmReset,
    onExpire: () => setActiveView('tabs'),
  });

  const dashboardUrl = React.useMemo(() => {
    try {
      return chrome.runtime.getURL('/dashboard.html');
    } catch {
      return '/dashboard.html';
    }
  }, []);

  React.useEffect(() => {
    return subscribeChatShortcuts(setShortcuts);
  }, []);

  React.useEffect(() => {
    if (!hostWindowId) return;
    return subscribeWindowChatTabBindings(hostWindowId, setTabBindings);
  }, [hostWindowId]);

  React.useEffect(() => {
    let mounted = true;
    let currentWinId: number | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const refreshWindowTabs = async () => {
      try {
        if (!currentWinId) {
          currentWinId = await getHostWindowId();
          if (mounted && currentWinId) setHostWindowId(currentWinId);
        }
        if (!currentWinId) return;
        const tabs = await chrome.tabs.query({ windowId: currentWinId });
        if (mounted) setWindowTabs(tabs);
      } catch {}
    };

    refreshWindowTabs();

    const onTabEvent = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        refreshWindowTabs();
      }, 45);
    };

    chrome.tabs?.onCreated?.addListener(onTabEvent);
    chrome.tabs?.onUpdated?.addListener(onTabEvent);
    chrome.tabs?.onRemoved?.addListener(onTabEvent);
    chrome.tabs?.onMoved?.addListener(onTabEvent);
    chrome.tabs?.onAttached?.addListener(onTabEvent);
    chrome.tabs?.onDetached?.addListener(onTabEvent);
    chrome.tabs?.onReplaced?.addListener(onTabEvent);

    return () => {
      mounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      chrome.tabs?.onCreated?.removeListener(onTabEvent);
      chrome.tabs?.onUpdated?.removeListener(onTabEvent);
      chrome.tabs?.onRemoved?.removeListener(onTabEvent);
      chrome.tabs?.onMoved?.removeListener(onTabEvent);
      chrome.tabs?.onAttached?.removeListener(onTabEvent);
      chrome.tabs?.onDetached?.removeListener(onTabEvent);
      chrome.tabs?.onReplaced?.removeListener(onTabEvent);
    };
  }, []);

  const matchedByShortcutId = React.useMemo(
    () => matchShortcutsToWindowTabs(shortcuts, windowTabs, tabBindings, dashboardUrl),
    [shortcuts, windowTabs, tabBindings, dashboardUrl]
  );

  // Opportunistically persist real live website favIconUrl onto shortcuts for offline reuse
  React.useEffect(() => {
    for (const sc of shortcuts) {
      const liveFav = matchedByShortcutId.get(sc.id)?.favIconUrl;
      if (liveFav && isValidWebFavicon(liveFav) && sc.favIconUrl !== liveFav) {
        cacheChatShortcutFavicon(sc.id, liveFav);
      }
    }
  }, [shortcuts, matchedByShortcutId]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const filteredShortcuts = React.useMemo(() => {
    if (!trimmedQuery) return shortcuts;
    return shortcuts.filter(
      (s) =>
        s.title.toLowerCase().includes(trimmedQuery) ||
        s.url.toLowerCase().includes(trimmedQuery)
    );
  }, [shortcuts, trimmedQuery]);

  const pinnedCount = React.useMemo(() => {
    const pinnedTabIds = new Set<number>();
    for (const tab of matchedByShortcutId.values()) {
      if (tab?.pinned && typeof tab.id === 'number') pinnedTabIds.add(tab.id);
    }
    return pinnedTabIds.size;
  }, [matchedByShortcutId]);

  const customShortcuts = React.useMemo(
    () => filteredShortcuts.filter((s) => s.category === 'custom'),
    [filteredShortcuts]
  );
  const aiShortcuts = React.useMemo(
    () => filteredShortcuts.filter((s) => s.category === 'ai'),
    [filteredShortcuts]
  );
  const messagingShortcuts = React.useMemo(
    () => filteredShortcuts.filter((s) => s.category === 'messaging'),
    [filteredShortcuts]
  );

  const handleToggleTile = async (shortcut: ChatShortcut, matchedTab?: chrome.tabs.Tab) => {
    const winId = hostWindowId ?? (await getHostWindowId());
    if (!winId) return;
    await toggleChatShortcutTab(shortcut, matchedTab, winId);
  };

  const handleDragStartTile = (e: React.DragEvent, shortcutId: string) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', shortcutId);
    setDraggingId(shortcutId);
  };

  const handleDragEndTile = () => {
    setDraggingId(null);
    setDragOverId(null);
  };

  const handleDragOverTile = (e: React.DragEvent, shortcutId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverId !== shortcutId) setDragOverId(shortcutId);
  };

  const handleDragLeaveTile = (shortcutId: string) => {
    if (dragOverId === shortcutId) setDragOverId(null);
  };

  const handleDropOnTile = async (e: React.DragEvent, targetShortcutId: string) => {
    e.preventDefault();
    const sourceId = draggingId || e.dataTransfer.getData('text/plain');
    setDraggingId(null);
    setDragOverId(null);
    if (sourceId && sourceId !== targetShortcutId) {
      await reorderChatShortcuts(sourceId, targetShortcutId);
    }
  };

  const handleDropOnEmptyCategory = async (sourceId: string, category: ChatCategory) => {
    setDraggingId(null);
    setDragOverId(null);
    if (sourceId) {
      await moveChatShortcutToCategory(sourceId, category);
    }
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (modal.mode === 'add') {
        await addChatShortcut({
          title: modal.title,
          url: modal.url,
          category: modal.category,
          emoji: modal.emoji,
        });
      } else if (modal.editingId) {
        await updateChatShortcut(modal.editingId, {
          title: modal.title,
          url: modal.url,
          category: modal.category,
          emoji: modal.emoji,
        });
      }
      setModal(CLOSED_MODAL);
    } catch (err: any) {
      setModal((prev) => ({
        ...prev,
        error: err?.message || 'Please enter a valid website URL.',
      }));
    }
  };

  const renderSection = (
    category: ChatCategory,
    title: string,
    icon: React.ReactNode,
    items: ChatShortcut[]
  ) => (
    <div
      onDragOver={(e) => {
        if (items.length === 0) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }
      }}
      onDrop={(e) => {
        if (items.length === 0) {
          e.preventDefault();
          const sourceId = draggingId || e.dataTransfer.getData('text/plain');
          handleDropOnEmptyCategory(sourceId, category);
        }
      }}
      className="tab-manager-card bg-slate-900 border border-slate-800 rounded-xl p-3 shadow-sm h-full flex flex-col"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80 mb-2.5">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span className="text-xs text-slate-400 font-medium">({items.length})</span>
        </div>

        <button
          type="button"
          onClick={() => setModal(createEmptyChatModal(category))}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-white border border-slate-700/70 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-blue-400" />
          <span>Add</span>
        </button>
      </div>

      {items.length > 0 ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
          {items.map((shortcut) => {
            const matchedTab = matchedByShortcutId.get(shortcut.id);
            return (
              <ChatTileCard
                key={shortcut.id}
                shortcut={shortcut}
                matchedTab={matchedTab}
                isDragging={draggingId === shortcut.id}
                isDragOver={dragOverId === shortcut.id && draggingId !== shortcut.id}
                onTogglePinOrOpen={() => handleToggleTile(shortcut, matchedTab)}
                onFocusTab={() => {
                  if (matchedTab?.id) focusChatTab(matchedTab.id, matchedTab.windowId);
                }}
                onCloseTab={() => {
                  if (matchedTab?.id) closeChatTab(matchedTab.id);
                }}
                onEdit={() => setModal(createEditChatModal(shortcut))}
                onDelete={() => deleteChatShortcut(shortcut.id)}
                onDragStart={(e) => handleDragStartTile(e, shortcut.id)}
                onDragEnd={handleDragEndTile}
                onDragOver={(e) => handleDragOverTile(e, shortcut.id)}
                onDragLeave={() => handleDragLeaveTile(shortcut.id)}
                onDrop={(e) => handleDropOnTile(e, shortcut.id)}
              />
            );
          })}
        </div>
      ) : (
        <div className="py-6 text-center text-xs text-slate-500 italic">
          No shortcuts in this section yet — click Add to pin your favorite site.
        </div>
      )}
    </div>
  );

  return (
    <div
      onPointerDown={recordActivity}
      onKeyDown={recordActivity}
      onWheel={recordActivity}
      onDragStart={recordActivity}
      className="px-5 sm:px-6 py-2.5 max-w-6xl mx-auto w-full select-none space-y-2.5 animate-in fade-in duration-100"
    >
      {/* Top Banner: Compact Global Speed Dial Header */}
      <div className="tab-manager-card bg-slate-900 border border-slate-800 rounded-xl px-4 py-2 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-blue-400 flex-shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-slate-100">
              Chat & AI Speed Dial
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700/80">
              Global • All Spaces
            </span>
            {pinnedCount > 0 && (
              <span className="chat-pinned-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                <Pin className="w-2.5 h-2.5" />
                <span>{pinnedCount} pinned on strip</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any tile to quietly pin it to your tab strip across all Spaces. Click again to unpin, or press × to close.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await resetDefaultChatShortcuts();
                  setConfirmReset(false);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-slate-800 transition cursor-pointer"
              title="Restore default AI & Chat presets (keeps Custom sites)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setModal(createEmptyChatModal('custom'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Site</span>
          </button>
        </div>
      </div>

      {/* Custom Category One-Liner Bar (Above AI Assistants & Chats & Messaging) */}
      <ChatCustomBar
        items={customShortcuts}
        matchedByShortcutId={matchedByShortcutId}
        draggingId={draggingId}
        dragOverId={dragOverId}
        onAddCustom={() => setModal(createEmptyChatModal('custom'))}
        onTogglePinOrOpen={handleToggleTile}
        onFocusTab={(tab) => {
          if (tab?.id) focusChatTab(tab.id, tab.windowId);
        }}
        onCloseTab={(tab) => {
          if (tab?.id) closeChatTab(tab.id);
        }}
        onEdit={(shortcut) => setModal(createEditChatModal(shortcut))}
        onDelete={(shortcutId) => deleteChatShortcut(shortcutId)}
        onDragStartTile={handleDragStartTile}
        onDragEndTile={handleDragEndTile}
        onDragOverTile={handleDragOverTile}
        onDragLeaveTile={handleDragLeaveTile}
        onDropOnTile={handleDropOnTile}
        onDropOnEmptyBar={(sourceId) => handleDropOnEmptyCategory(sourceId, 'custom')}
      />

      {/* Side-by-Side Category Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
        {renderSection(
          'ai',
          'AI Assistants',
          <Bot className="w-4 h-4 text-blue-400" />,
          aiShortcuts
        )}

        {renderSection(
          'messaging',
          'Chats & Messaging',
          <MessageCircle className="w-4 h-4 text-emerald-400" />,
          messagingShortcuts
        )}
      </div>

      {/* Bottom Action Bar: Back to Tabs + Live Idle Auto-Return Countdown */}
      <div className="flex justify-center pt-0.5">
        <button
          type="button"
          onClick={() => setActiveView('tabs')}
          title={
            remainingSeconds !== null
              ? `Idle auto-return active — returning to Tabs in ${formatCountdownBadge(remainingSeconds)}`
              : 'Return to Tabs view'
          }
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/80 shadow-sm transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
          <span>Back to Tabs</span>
          {remainingSeconds !== null && remainingSeconds > 0 && (
            <span className="chat-pinned-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30">
              <Clock className="w-2.5 h-2.5" />
              <span>{formatCountdownBadge(remainingSeconds)}</span>
            </span>
          )}
        </button>
      </div>

      <ChatShortcutModal
        modal={modal}
        onChange={setModal}
        onClose={() => setModal(CLOSED_MODAL)}
        onSubmit={handleModalSubmit}
      />
    </div>
  );
};
