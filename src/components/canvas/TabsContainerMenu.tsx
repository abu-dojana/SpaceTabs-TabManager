import React from 'react';
import { type Space } from '@/db/schema';
import { type ExportFormat } from '@/services/tabManager';
import { useFixedPopover } from '@/hooks/useFixedPopover';
import {
  MoreVertical,
  Link2,
  Check,
  ArrowDownAZ,
  Globe,
  Download,
  Upload,
  FileCode,
  FileText,
  CheckSquare,
  FolderInput,
  ChevronRight,
  PauseCircle,
  PanelTop,
  PanelTopClose,
  RotateCw,
  Layers,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface TabsContainerMenuProps {
  isOpen: boolean;
  menuRef: React.RefObject<HTMLDivElement>;
  isCopiedAll: boolean;
  allSelected: boolean;
  hasGroups: boolean;
  isChromeGroupSyncSupported: boolean;
  isChromeGroupSyncActive: boolean;
  spaces?: Space[];
  activeSpaceId: string | null;
  showMoveAllSubmenu: boolean;
  onToggleMenu: (e: React.MouseEvent) => void;
  onToggleMoveAllSubmenu: (e: React.MouseEvent) => void;
  onCopyAllLinks: () => void;
  onSortAlphabetically: () => void;
  onSortByDomain: () => void;
  onGroupByDomain: () => void;
  onUngroupAll: () => void;
  onToggleChromeGroupSync: () => void;
  onExportSpace: (format: ExportFormat) => void;
  onImportIntoSpace: () => void;
  onSelectAllToggle: () => void;
  onMoveAllTabs: (targetSpaceId: string | null) => void;
  onSuspendAllTabs: () => void;
  onCloseAllFromStrip: () => void;
  onReloadAllTabs: () => void;
  onCloseDuplicates: () => void;
  onCloseAllTabs: () => void;
}

export const TabsContainerMenu: React.FC<TabsContainerMenuProps> = ({
  isOpen,
  menuRef,
  isCopiedAll,
  allSelected,
  hasGroups,
  isChromeGroupSyncSupported,
  isChromeGroupSyncActive,
  spaces,
  activeSpaceId,
  showMoveAllSubmenu,
  onToggleMenu,
  onToggleMoveAllSubmenu,
  onCopyAllLinks,
  onSortAlphabetically,
  onSortByDomain,
  onGroupByDomain,
  onUngroupAll,
  onToggleChromeGroupSync,
  onExportSpace,
  onImportIntoSpace,
  onSelectAllToggle,
  onMoveAllTabs,
  onSuspendAllTabs,
  onCloseAllFromStrip,
  onReloadAllTabs,
  onCloseDuplicates,
  onCloseAllTabs,
}) => {
  const [showExportSubmenu, setShowExportSubmenu] = React.useState(false);
  const menuPopoverRef = useFixedPopover({
    isOpen,
    align: 'right',
    offset: 6,
  });

  React.useEffect(() => {
    if (!isOpen) {
      setShowExportSubmenu(false);
    }
  }, [isOpen]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={onToggleMenu}
        className={`p-1 rounded transition ${
          isOpen
            ? 'bg-slate-800 text-blue-400'
            : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
        }`}
        title="Tabs options"
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          ref={menuPopoverRef}
          className="fixed z-50 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 text-xs select-none animate-in fade-in zoom-in-95 duration-100"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 1. Copy all links */}
          <button
            onClick={onCopyAllLinks}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center justify-between transition"
          >
            <div className="flex items-center gap-2.5">
              <Link2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Copy all links</span>
            </div>
            {isCopiedAll && (
              <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                <Check className="w-3 h-3" /> Copied
              </span>
            )}
          </button>

          {/* 2. Sort alphabetically */}
          <button
            onClick={onSortAlphabetically}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <ArrowDownAZ className="w-3.5 h-3.5 text-slate-400" />
            <span>Sort alphabetically</span>
          </button>

          {/* 3. Sort by domain */}
          <button
            onClick={onSortByDomain}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <Globe className="w-3.5 h-3.5 text-slate-400" />
            <span>Sort by domain</span>
          </button>

          {/* 3b. Group by domain */}
          <button
            onClick={onGroupByDomain}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
            title="Cluster domains with 2+ tabs into colored tab groups"
          >
            <Sparkles className="w-3.5 h-3.5 text-violet-400" />
            <span>Group by domain</span>
          </button>

          {hasGroups && (
            <button
              onClick={onUngroupAll}
              className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>Ungroup all tabs</span>
            </button>
          )}

          {isChromeGroupSyncSupported && (
            <button
              onClick={onToggleChromeGroupSync}
              className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center justify-between transition"
              title={
                isChromeGroupSyncActive
                  ? '2-way native Chrome Tab Groups sync is active (click to turn off)'
                  : 'Mirror SpaceTabs groups as native collapsible Chrome Tab Groups (2-way sync)'
              }
            >
              <div className="flex items-center gap-2.5">
                <PanelTop
                  className={`w-3.5 h-3.5 ${
                    isChromeGroupSyncActive ? 'text-emerald-400' : 'text-sky-400'
                  }`}
                />
                <span>
                  {isChromeGroupSyncActive ? 'Browser strip sync' : 'Sync groups to strip'}
                </span>
              </div>
              {isChromeGroupSyncActive && (
                <span className="px-1.5 py-0 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                  ON
                </span>
              )}
            </button>
          )}

          {/* 4. Export this space (JSON / HTML submenu) */}
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowExportSubmenu((prev) => !prev);
                if (showMoveAllSubmenu) {
                  onToggleMoveAllSubmenu(e);
                }
              }}
              className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center justify-between transition"
            >
              <div className="flex items-center gap-2.5">
                <Download className="w-3.5 h-3.5 text-slate-400" />
                <span>Export this space</span>
              </div>
              <ChevronRight className="w-3 h-3 text-slate-500" />
            </button>

            {showExportSubmenu && (
              <div className="absolute right-full top-0 mr-1.5 w-48 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl py-1">
                <div className="px-3 py-1 text-[10px] uppercase font-semibold text-slate-400 border-b border-slate-800">
                  Export format
                </div>
                <button
                  onClick={() => {
                    setShowExportSubmenu(false);
                    onExportSpace('json');
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
                >
                  <FileCode className="w-3.5 h-3.5 text-blue-400" />
                  <span>Export as JSON (.json)</span>
                </button>
                <button
                  onClick={() => {
                    setShowExportSubmenu(false);
                    onExportSpace('html');
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export as HTML (.html)</span>
                </button>
              </div>
            )}
          </div>

          {/* 5. Import into this space */}
          <button
            onClick={onImportIntoSpace}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <Upload className="w-3.5 h-3.5 text-slate-400" />
            <span>Import into this space</span>
          </button>

          <div className="border-t border-slate-800 my-1" />

          {/* 6. Select all tabs */}
          <button
            onClick={onSelectAllToggle}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
            <span>{allSelected ? 'Deselect all' : 'Select all tabs'}</span>
          </button>

          {/* 7. Move all tabs */}
          {spaces && (
            <div className="relative">
              <button
                onClick={(e) => {
                  setShowExportSubmenu(false);
                  onToggleMoveAllSubmenu(e);
                }}
                className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center justify-between transition"
              >
                <div className="flex items-center gap-2.5">
                  <FolderInput className="w-3.5 h-3.5 text-slate-400" />
                  <span>Move all tabs</span>
                </div>
                <ChevronRight className="w-3 h-3 text-slate-500" />
              </button>

              {showMoveAllSubmenu && (
                <div className="absolute right-full bottom-0 mr-1.5 w-48 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl py-1 max-h-48 overflow-y-auto">
                  <div className="px-3 py-1 text-[10px] uppercase font-semibold text-slate-400 border-b border-slate-800">
                    Move all tabs to
                  </div>
                  {activeSpaceId !== null && (
                    <button
                      onClick={() => onMoveAllTabs(null)}
                      className="w-full text-left px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white flex items-center gap-2 border-b border-slate-800/60 pb-2 mb-1"
                    >
                      <span>📄</span>
                      <span className="truncate">Unsaved Session</span>
                    </button>
                  )}
                  {spaces
                    .filter((s) => s.id !== activeSpaceId)
                    .map((s) => (
                      <button
                        key={s.id}
                        onClick={() => onMoveAllTabs(s.id)}
                        className="w-full text-left px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white flex items-center gap-2"
                      >
                        <span>{s.icon || '📁'}</span>
                        <span className="truncate">{s.name}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* 8. Suspend all tabs */}
          <button
            onClick={onSuspendAllTabs}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <PauseCircle className="w-3.5 h-3.5 text-slate-400" />
            <span>Suspend all tabs</span>
          </button>

          {/* 9. Close all from tab strip (keep in space) */}
          <button
            onClick={onCloseAllFromStrip}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
            title="Close open browser tabs from top tab strip while keeping them saved in this space"
          >
            <PanelTopClose className="w-3.5 h-3.5 text-amber-400" />
            <span>Close all from tab strip</span>
          </button>

          {/* 10. Reload all tabs */}
          <button
            onClick={onReloadAllTabs}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <RotateCw className="w-3.5 h-3.5 text-slate-400" />
            <span>Reload all tabs</span>
          </button>

          <div className="border-t border-slate-800 my-1" />

          {/* 10. Close duplicate tabs */}
          <button
            onClick={onCloseDuplicates}
            className="w-full text-left px-3 py-2 text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2.5 transition"
          >
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            <span>Close duplicate tabs</span>
          </button>

          {/* 11. Close all tabs */}
          <button
            onClick={onCloseAllTabs}
            className="w-full text-left px-3 py-2 text-red-400 hover:bg-red-500/10 hover:text-red-300 flex items-center gap-2.5 transition"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            <span>Close all tabs</span>
          </button>
        </div>
      )}
    </div>
  );
};
