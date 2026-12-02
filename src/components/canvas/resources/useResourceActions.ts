import React from 'react';
import { db } from '@/db';
import { type ResourceSection, type ResourceItem, UNSAVED_SPACE_ID } from '@/db/schema';
import { recordTombstone, recordTombstones } from '@/services/driveSync';
import { focusOrOpenTab } from '@/services/tabManager';
import { decodeRealUrl, extractDomain } from '@/utils/urlFilter';
import { usePersistedSet } from '@/hooks/usePersistedSet';
import {
  detectResourceType,
  normalizeResourceUrl,
  reorderResourceItemToTarget,
  reorderResourceSectionToTarget,
  sortResourceSectionsAlphabetically,
  sortSectionResourceItems,
} from './resourceUtils';

export interface ResourceModalState {
  isOpen: boolean;
  mode: 'add' | 'edit';
  sectionId: string;
  itemId?: string;
  title: string;
  url: string;
}

interface UseResourceActionsParams {
  targetSpaceId: string;
  sections: ResourceSection[] | undefined;
  itemsBySection: Map<string, ResourceItem[]>;
}

export function useResourceActions({
  targetSpaceId,
  sections,
  itemsBySection,
}: UseResourceActionsParams) {
  // UI state
  const [collapsedSections, setCollapsedSections] = usePersistedSet(
    'spacetabs_collapsed_resource_sections'
  );
  const [isAddingSection, setIsAddingSection] = React.useState(false);
  const [newSectionTitle, setNewSectionTitle] = React.useState('');
  const [editingSectionId, setEditingSectionId] = React.useState<string | null>(null);
  const [editingSectionTitle, setEditingSectionTitle] = React.useState('');

  // Dropdown states
  const [activeSectionMenuId, setActiveSectionMenuId] = React.useState<string | null>(null);
  const [activeItemMenuId, setActiveItemMenuId] = React.useState<string | null>(null);
  const [addOpenTabSectionId, setAddOpenTabSectionId] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  // Add / Edit Resource Modal
  const [resourceModal, setResourceModal] = React.useState<ResourceModalState>({
    isOpen: false,
    mode: 'add',
    sectionId: '',
    title: '',
    url: '',
  });

  // Drag and drop state (items & sections)
  const [draggingItemId, setDraggingItemId] = React.useState<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = React.useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = React.useState<string | null>(null);
  const [dragOverItemPosition, setDragOverItemPosition] = React.useState<'top' | 'bottom' | null>(
    null
  );

  const [draggingSectionId, setDraggingSectionId] = React.useState<string | null>(null);
  const [dragOverSectionCardId, setDragOverSectionCardId] = React.useState<string | null>(null);
  const [dragOverSectionPosition, setDragOverSectionPosition] = React.useState<
    'top' | 'bottom' | null
  >(null);

  const sectionMenuRef = React.useRef<HTMLDivElement>(null);
  const itemMenuRef = React.useRef<HTMLDivElement>(null);
  const openTabsDropdownRef = React.useRef<HTMLDivElement>(null);
  const editSectionInputRef = React.useRef<HTMLInputElement>(null);

  // Click-away listener to dismiss active menus
  React.useEffect(() => {
    if (!activeSectionMenuId && !activeItemMenuId && !addOpenTabSectionId) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (sectionMenuRef.current && !sectionMenuRef.current.contains(e.target as Node)) {
        setActiveSectionMenuId(null);
      }
      if (itemMenuRef.current && !itemMenuRef.current.contains(e.target as Node)) {
        setActiveItemMenuId(null);
      }
      if (openTabsDropdownRef.current && !openTabsDropdownRef.current.contains(e.target as Node)) {
        setAddOpenTabSectionId(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveSectionMenuId(null);
        setActiveItemMenuId(null);
        setAddOpenTabSectionId(null);
      }
    };

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeSectionMenuId, activeItemMenuId, addOpenTabSectionId]);

  // Focus rename section input
  React.useEffect(() => {
    if (editingSectionId && editSectionInputRef.current) {
      editSectionInputRef.current.focus();
      editSectionInputRef.current.select();
    }
  }, [editingSectionId]);

  // Toggle section collapse
  const toggleSectionCollapse = (sectionId: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  // Create new section
  const handleCreateSection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const title = newSectionTitle.trim() || 'New Section';
    const count = sections?.length || 0;
    const now = Date.now();

    await db.resourceSections.add({
      id: crypto.randomUUID(),
      spaceId: targetSpaceId,
      title,
      order: count,
      updatedAt: now,
    });

    setNewSectionTitle('');
    setIsAddingSection(false);
  };

  // Start editing section title
  const handleStartRenameSection = (section: ResourceSection) => {
    setEditingSectionId(section.id);
    setEditingSectionTitle(section.title);
    setActiveSectionMenuId(null);
  };

  // Save renamed section
  const handleSaveRenameSection = async () => {
    if (!editingSectionId) return;
    const title = editingSectionTitle.trim();
    if (title) {
      await db.resourceSections.update(editingSectionId, {
        title,
        updatedAt: Date.now(),
      });
    }
    setEditingSectionId(null);
  };

  // Delete section and its items
  const handleDeleteSection = async (sectionId: string) => {
    setActiveSectionMenuId(null);
    setCollapsedSections((prev) => {
      if (!prev.has(sectionId)) return prev;
      const next = new Set(prev);
      next.delete(sectionId);
      return next;
    });
    const itemsToDelete = await db.resourceItems.where('sectionId').equals(sectionId).toArray();
    if (targetSpaceId !== UNSAVED_SPACE_ID) {
      const space = await db.spaces.get(targetSpaceId).catch(() => undefined);
      if (!space?.isUnsaved) {
        await recordTombstones([
          { id: sectionId, table: 'resource_sections' as const },
          ...itemsToDelete.map((it) => ({ id: it.id, table: 'resource_items' as const })),
        ]).catch(() => {});
      }
    }

    for (const it of itemsToDelete) {
      await db.resourceItems.delete(it.id);
    }
    await db.resourceSections.delete(sectionId);
  };

  // Open all resources in a section
  const handleOpenAllInSection = async (sectionId: string) => {
    setActiveSectionMenuId(null);
    const items = itemsBySection.get(sectionId) || [];
    for (const it of items) {
      try {
        await chrome.tabs.create({ url: it.url, active: false });
      } catch {}
    }
  };

  // Open resource link
  const handleOpenResource = async (url: string) => {
    await focusOrOpenTab(url);
  };

  // Copy resource link
  const handleCopyLink = async (id: string, url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    setActiveItemMenuId(null);
  };

  // Delete resource item
  const handleDeleteItem = async (itemId: string) => {
    setActiveItemMenuId(null);
    if (targetSpaceId !== UNSAVED_SPACE_ID) {
      const space = await db.spaces.get(targetSpaceId).catch(() => undefined);
      if (!space?.isUnsaved) {
        await recordTombstone(itemId, 'resource_items').catch(() => {});
      }
    }
    await db.resourceItems.delete(itemId);
  };

  // Move resource item to another section
  const handleMoveItemToSection = async (itemId: string, newSectionId: string) => {
    setActiveItemMenuId(null);
    const targetItems = itemsBySection.get(newSectionId) || [];
    await db.resourceItems.update(itemId, {
      sectionId: newSectionId,
      order: targetItems.length,
      updatedAt: Date.now(),
    });
  };

  // Open Add Resource modal
  const handleOpenAddResource = (sectionId: string) => {
    setActiveSectionMenuId(null);
    setResourceModal({
      isOpen: true,
      mode: 'add',
      sectionId,
      title: '',
      url: '',
    });
  };

  // Open Edit Resource modal
  const handleOpenEditResource = (item: ResourceItem) => {
    setActiveItemMenuId(null);
    setResourceModal({
      isOpen: true,
      mode: 'edit',
      sectionId: item.sectionId,
      itemId: item.id,
      title: item.title,
      url: item.url,
    });
  };

  // Submit Add / Edit Resource form
  const handleSaveResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resourceModal.url.trim()) return;

    const cleanUrl = normalizeResourceUrl(resourceModal.url);
    const title = resourceModal.title.trim() || extractDomain(cleanUrl);
    const type = detectResourceType(cleanUrl);
    const now = Date.now();

    if (resourceModal.mode === 'add') {
      const existingItems = itemsBySection.get(resourceModal.sectionId) || [];
      await db.resourceItems.add({
        id: crypto.randomUUID(),
        sectionId: resourceModal.sectionId,
        title,
        url: cleanUrl,
        type,
        order: existingItems.length,
        createdAt: now,
        updatedAt: now,
      });
    } else if (resourceModal.mode === 'edit' && resourceModal.itemId) {
      await db.resourceItems.update(resourceModal.itemId, {
        title,
        url: cleanUrl,
        type,
        updatedAt: now,
      });
    }

    setResourceModal({ isOpen: false, mode: 'add', sectionId: '', title: '', url: '' });
  };

  // Workona-style: Add Open Tab as Resource
  const handleAddOpenTabAsResource = async (
    sectionId: string,
    tab: { title: string; url: string; favIconUrl?: string }
  ) => {
    const existingItems = itemsBySection.get(sectionId) || [];
    const now = Date.now();
    const type = detectResourceType(tab.url);

    await db.resourceItems.add({
      id: crypto.randomUUID(),
      sectionId,
      title: tab.title || extractDomain(tab.url),
      url: decodeRealUrl(tab.url),
      favIconUrl: tab.favIconUrl,
      type,
      order: existingItems.length,
      createdAt: now,
      updatedAt: now,
    });

    setAddOpenTabSectionId(null);
  };

  // Drag and drop handlers (Items & Sections)
  const handleItemDragStart = (e: React.DragEvent, itemId: string) => {
    e.stopPropagation();
    setDraggingItemId(itemId);
    setDraggingSectionId(null);
    e.dataTransfer.setData('text/plain', itemId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleItemDragEnd = () => {
    setDraggingItemId(null);
    setDragOverItemId(null);
    setDragOverItemPosition(null);
    setDragOverSectionId(null);
  };

  const handleItemDragOver = (e: React.DragEvent, itemId: string) => {
    if (!draggingItemId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    if (draggingItemId === itemId) {
      if (dragOverItemId !== null) {
        setDragOverItemId(null);
        setDragOverItemPosition(null);
      }
      return;
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pos: 'top' | 'bottom' = e.clientY < rect.top + rect.height / 2 ? 'top' : 'bottom';
    if (dragOverItemId !== itemId || dragOverItemPosition !== pos) {
      setDragOverItemId(itemId);
      setDragOverItemPosition(pos);
    }
  };

  const handleItemDragLeave = (itemId: string) => {
    if (dragOverItemId === itemId) {
      setDragOverItemId(null);
      setDragOverItemPosition(null);
    }
  };

  const handleItemDrop = async (
    e: React.DragEvent,
    targetSectionId: string,
    targetItemId: string
  ) => {
    if (!draggingItemId) return;
    e.preventDefault();
    e.stopPropagation();

    const dropPos = dragOverItemPosition || 'bottom';
    const fromItemId = draggingItemId;

    setDraggingItemId(null);
    setDragOverItemId(null);
    setDragOverItemPosition(null);
    setDragOverSectionId(null);

    await reorderResourceItemToTarget(fromItemId, targetSectionId, targetItemId, dropPos);
  };

  const handleSectionDragStart = (e: React.DragEvent, sectionId: string) => {
    if (draggingItemId) return;
    setDraggingSectionId(sectionId);
    e.dataTransfer.setData('application/x-resource-section', sectionId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleSectionDragEnd = () => {
    setDraggingSectionId(null);
    setDragOverSectionCardId(null);
    setDragOverSectionPosition(null);
  };

  const handleSectionCardDragOver = (e: React.DragEvent, sectionId: string) => {
    if (draggingSectionId) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (draggingSectionId === sectionId) {
        if (dragOverSectionCardId !== null) {
          setDragOverSectionCardId(null);
          setDragOverSectionPosition(null);
        }
        return;
      }
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const pos: 'top' | 'bottom' = e.clientY < rect.top + rect.height / 2 ? 'top' : 'bottom';
      if (dragOverSectionCardId !== sectionId || dragOverSectionPosition !== pos) {
        setDragOverSectionCardId(sectionId);
        setDragOverSectionPosition(pos);
      }
      return;
    }

    if (draggingItemId) {
      e.preventDefault();
      if (dragOverSectionId !== sectionId) {
        setDragOverSectionId(sectionId);
      }
    }
  };

  const handleSectionCardDragLeave = (e: React.DragEvent, sectionId: string) => {
    const currentTarget = e.currentTarget as HTMLElement;
    if (currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverSectionId === sectionId) {
      setDragOverSectionId(null);
    }
    if (dragOverSectionCardId === sectionId) {
      setDragOverSectionCardId(null);
      setDragOverSectionPosition(null);
    }
  };

  const handleSectionDrop = async (e: React.DragEvent, targetSectionId: string) => {
    e.preventDefault();
    setDragOverSectionId(null);

    if (draggingSectionId && sections) {
      const fromSectionId = draggingSectionId;
      const dropPos = dragOverSectionPosition || 'bottom';
      setDraggingSectionId(null);
      setDragOverSectionCardId(null);
      setDragOverSectionPosition(null);
      await reorderResourceSectionToTarget(sections, fromSectionId, targetSectionId, dropPos);
      return;
    }

    if (!draggingItemId) return;

    const item = await db.resourceItems.get(draggingItemId);
    setDraggingItemId(null);
    setDragOverItemId(null);
    setDragOverItemPosition(null);
    if (!item) return;

    if (item.sectionId !== targetSectionId) {
      const targetItems = itemsBySection.get(targetSectionId) || [];
      await db.resourceItems.update(item.id, {
        sectionId: targetSectionId,
        order: targetItems.length,
        updatedAt: Date.now(),
      });
    }
  };

  // Move section up or down
  const handleMoveSectionByOffset = async (sectionId: string, offset: -1 | 1) => {
    setActiveSectionMenuId(null);
    if (!sections || sections.length < 2) return;
    const idx = sections.findIndex((s) => s.id === sectionId);
    const targetIdx = idx + offset;
    if (idx === -1 || targetIdx < 0 || targetIdx >= sections.length) return;
    await reorderResourceSectionToTarget(
      sections,
      sectionId,
      sections[targetIdx].id,
      offset < 0 ? 'top' : 'bottom'
    );
  };

  // Sort all sections in this space alphabetically (A-Z)
  const handleSortSectionsAlphabetically = async () => {
    if (!sections) return;
    await sortResourceSectionsAlphabetically(sections);
  };

  // Sort items inside a section alphabetically (A-Z)
  const handleSortSectionItemsAlphabetically = async (sectionId: string) => {
    setActiveSectionMenuId(null);
    await sortSectionResourceItems(sectionId, 'title');
  };

  // Sort items inside a section by domain
  const handleSortSectionItemsByDomain = async (sectionId: string) => {
    setActiveSectionMenuId(null);
    await sortSectionResourceItems(sectionId, 'domain');
  };

  return {
    collapsedSections,
    isAddingSection,
    setIsAddingSection,
    newSectionTitle,
    setNewSectionTitle,
    editingSectionId,
    setEditingSectionId,
    editingSectionTitle,
    setEditingSectionTitle,
    activeSectionMenuId,
    setActiveSectionMenuId,
    activeItemMenuId,
    setActiveItemMenuId,
    addOpenTabSectionId,
    setAddOpenTabSectionId,
    copiedId,
    resourceModal,
    setResourceModal,
    draggingItemId,
    dragOverSectionId,
    setDragOverSectionId,
    dragOverItemId,
    dragOverItemPosition,
    draggingSectionId,
    dragOverSectionCardId,
    dragOverSectionPosition,
    sectionMenuRef,
    itemMenuRef,
    openTabsDropdownRef,
    editSectionInputRef,
    toggleSectionCollapse,
    handleCreateSection,
    handleStartRenameSection,
    handleSaveRenameSection,
    handleDeleteSection,
    handleOpenAllInSection,
    handleOpenResource,
    handleCopyLink,
    handleDeleteItem,
    handleMoveItemToSection,
    handleOpenAddResource,
    handleOpenEditResource,
    handleSaveResource,
    handleAddOpenTabAsResource,
    handleItemDragStart,
    handleItemDragEnd,
    handleItemDragOver,
    handleItemDragLeave,
    handleItemDrop,
    handleSectionDragStart,
    handleSectionDragEnd,
    handleSectionCardDragOver,
    handleSectionCardDragLeave,
    handleSectionDrop,
    handleMoveSectionByOffset,
    handleSortSectionsAlphabetically,
    handleSortSectionItemsAlphabetically,
    handleSortSectionItemsByDomain,
  };
}
