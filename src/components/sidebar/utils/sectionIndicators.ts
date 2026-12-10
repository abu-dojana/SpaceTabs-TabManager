export interface SectionIndicatorState {
  hasActiveSpace: boolean;
  otherWindowSpaceCount: number;
  hasOtherWindowSpace: boolean;
}

/**
 * Collects space IDs currently bound to any browser window other than `currentWindowId`.
 * Returns an empty set while `currentWindowId` is null to avoid flashing the current
 * window's space as an "other window" indicator on initial mount.
 */
export function getOtherWindowSpaceIds(
  windowSpaces: ReadonlyMap<number, string | null>,
  currentWindowId: number | null
): Set<string> {
  const ids = new Set<string>();
  if (currentWindowId === null) {
    return ids;
  }
  for (const [windowId, spaceId] of windowSpaces.entries()) {
    if (windowId !== currentWindowId && spaceId) {
      ids.add(spaceId);
    }
  }
  return ids;
}

/**
 * Finds the first other browser window ID hosting `spaceId`, or null when none
 * or before `currentWindowId` resolves.
 */
export function findOtherWindowIdForSpace(
  windowSpaces: ReadonlyMap<number, string | null>,
  currentWindowId: number | null,
  spaceId: string
): number | null {
  if (currentWindowId === null) {
    return null;
  }
  for (const [windowId, boundSpaceId] of windowSpaces.entries()) {
    if (boundSpaceId === spaceId && windowId !== currentWindowId) {
      return windowId;
    }
  }
  return null;
}

/**
 * Computes section-header indicator flags for a section's spaces.
 */
export function getSectionIndicatorState(
  sectionSpaces: ReadonlyArray<{ id: string }>,
  activeSpaceId: string | null,
  otherWindowSpaceIds: ReadonlySet<string>,
  showSectionActiveDot: boolean
): SectionIndicatorState {
  if (!showSectionActiveDot) {
    return {
      hasActiveSpace: false,
      otherWindowSpaceCount: 0,
      hasOtherWindowSpace: false,
    };
  }

  let hasActiveSpace = false;
  let otherWindowSpaceCount = 0;

  for (const space of sectionSpaces) {
    if (activeSpaceId !== null && space.id === activeSpaceId) {
      hasActiveSpace = true;
    }
    if (otherWindowSpaceIds.has(space.id)) {
      otherWindowSpaceCount++;
    }
  }

  return {
    hasActiveSpace,
    otherWindowSpaceCount,
    hasOtherWindowSpace: otherWindowSpaceCount > 0,
  };
}
