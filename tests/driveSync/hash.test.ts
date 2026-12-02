import { describe, expect, it } from 'vitest';
import { computeExportHash } from '@/services/driveSync/hash';
import { type DriveDataExport } from '@/db/schema';

function makeBaseExport(): DriveDataExport {
  return {
    exportedAt: 1700000000000,
    spaces: [
      {
        id: 'sp-1',
        name: 'Courses',
        icon: '📚',
        order: 0,
        createdAt: 100,
        updatedAt: 200,
        isArchived: false,
      },
      {
        id: 'sp-2',
        name: 'Work',
        icon: '💼',
        order: 1,
        createdAt: 100,
        updatedAt: 200,
        isArchived: false,
      },
    ],
    tabs: [
      {
        id: 'tab-1',
        spaceId: 'sp-1',
        url: 'https://example.com',
        title: 'Example',
        order: 0,
        createdAt: 100,
        updatedAt: 500,
      },
    ],
    tabGroups: [],
    resourceSections: [],
    resourceItems: [],
    notes: [
      {
        id: 'note-1',
        spaceId: 'sp-1',
        title: 'Lecture 1',
        content: 'Hello world',
        order: 0,
        createdAt: 100,
        updatedAt: 300,
      },
    ],
    tasks: [],
    deletedIds: [{ id: 'old-tab', table: 'tabs', deletedAt: 999 }],
  };
}

describe('computeExportHash', () => {
  it('ignores exportedAt, updatedAt, chromeTabId, windowId, and undefined optional fields', async () => {
    const a = makeBaseExport();
    const b: DriveDataExport = {
      ...makeBaseExport(),
      exportedAt: 1999999999999,
      tabGroups: undefined, // v1.4.4 - v1.5.x compatibility
      spaces: [...a.spaces].reverse().map((s) => ({ ...s, updatedAt: 999999 })),
      tabs: [
        {
          ...a.tabs[0],
          chromeTabId: 42,
          windowId: 7,
          groupId: undefined,
          updatedAt: 88888888, // Quick Recall tab activation bump
        },
      ],
    };

    expect(await computeExportHash(a)).toBe(await computeExportHash(b));
  });

  it('changes whenever any syncable field, ordering, or tombstone changes', async () => {
    const base = makeBaseExport();
    const baseHash = await computeExportHash(base);

    const renamedSpace = makeBaseExport();
    renamedSpace.spaces[0].name = 'Updated Courses';
    expect(await computeExportHash(renamedSpace)).not.toBe(baseHash);

    const reorderedNote = makeBaseExport();
    reorderedNote.notes[0].order = 3; // Note reorder without updatedAt change still changes hash
    expect(await computeExportHash(reorderedNote)).not.toBe(baseHash);

    const groupedTab = makeBaseExport();
    groupedTab.tabs[0].groupId = 'grp-1';
    expect(await computeExportHash(groupedTab)).not.toBe(baseHash);

    const extraTombstone = makeBaseExport();
    extraTombstone.deletedIds.push({ id: 'del-2', table: 'spaces', deletedAt: 1234 });
    expect(await computeExportHash(extraTombstone)).not.toBe(baseHash);
  });
});
