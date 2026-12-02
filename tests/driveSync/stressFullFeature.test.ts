import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from './setupChromeMock';
import { db } from '@/db';
import { type DriveDataExport } from '@/db/schema';
import {
  DRIVE_SYNC_SOON_ALARM,
  flushUnsyncedOnClose,
  forcePullFromDrive,
  forcePushToDrive,
  getSyncMeta,
  getTombstones,
  recordTombstone,
  recordTombstones,
  setGoogleProfile,
  setTombstones,
  syncNow,
  updateCloudSyncSettings,
  updateSyncMeta,
  STORAGE_KEY_TOKEN,
} from '@/services/driveSync';
import {
  archiveSpace,
  deleteSpacePermanently,
  duplicateSpace,
  renameSpace,
  restoreSpace,
} from '@/services/spaces/spaceActions';
import { importSpacesFromFile } from '@/services/spaces/spaceImport';
import { closeTabs, moveTabsToSpace } from '@/services/tabManager/tabOperations';
import {
  assignTabsToGroup,
  createTabGroup,
  deleteTabGroupAndTabs,
  renameTabGroup,
  ungroupTabGroup,
} from '@/services/tabManager/tabGroups';
import {
  getWindowActiveSpaceId,
  setWindowActiveSpaceId,
} from '@/services/tabManager/windowSpaces';

/**
 * Realistic in-memory Google Drive v3 backend that computes real MD5 checksums of uploaded
 * JSON bytes AND simulates Google Drive's asynchronous background indexer incrementing
 * `file.version` after every upload.
 */
function createMockDriveServer() {
  let folderCreated = false;
  let storedJson: string | null = null;
  let storedMd5: string | undefined;
  let internalVersion = 1000;
  let modifiedTime = '2026-12-02T00:00:00.000Z';
  const requestLog: { method: string; kind: 'meta' | 'list' | 'download' | 'upload' }[] = [];

  const md5Of = (content: string) => crypto.createHash('md5').update(content, 'utf8').digest('hex');

  const handler = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method || 'GET';
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    // 1. Upload (multipart POST or media PATCH)
    if (url.includes('/upload/drive/v3/files')) {
      requestLog.push({ method, kind: 'upload' });
      const rawBody = String(init?.body || '');
      let extractedJson = rawBody;
      if (url.includes('uploadType=multipart')) {
        const lines = rawBody.split('\r\n');
        const idx = lines.findIndex((l) => l === 'Content-Type: application/json');
        extractedJson = lines.slice(idx + 2, lines.length - 1).join('\r\n').trim();
      }
      JSON.parse(extractedJson); // Assert valid JSON uploaded!
      storedJson = extractedJson;
      storedMd5 = md5Of(extractedJson);
      internalVersion += 1;
      modifiedTime = new Date(Date.now() + internalVersion).toISOString();
      return json({
        id: 'drive-data-file-id',
        version: String(internalVersion),
        md5Checksum: storedMd5,
        modifiedTime,
      });
    }

    // 2. Download (?alt=media)
    if (url.includes('alt=media')) {
      requestLog.push({ method, kind: 'download' });
      if (!storedJson) return json({ error: { message: 'Not Found' } }, 404);
      return new Response(storedJson, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 3. Direct metadata check on file or folder
    if (url.includes('/drive/v3/files/drive-data-file-id')) {
      requestLog.push({ method, kind: 'meta' });
      if (!storedJson) return json({ error: { message: 'Not Found' } }, 404);
      // Simulate Google Drive's async indexer bumping `version` without changing `md5Checksum`!
      internalVersion += 1;
      return json({
        id: 'drive-data-file-id',
        name: 'data.json',
        version: String(internalVersion),
        md5Checksum: storedMd5,
        modifiedTime,
        trashed: false,
      });
    }

    if (url.includes('/drive/v3/files/drive-folder-id')) {
      requestLog.push({ method, kind: 'meta' });
      if (!folderCreated) return json({ error: { message: 'Not Found' } }, 404);
      return json({
        id: 'drive-folder-id',
        name: 'SpaceTabs_Data',
        webViewLink: 'https://drive.google.com/drive/folders/drive-folder-id',
        trashed: false,
      });
    }

    // 4. Folder creation
    if (url === 'https://www.googleapis.com/drive/v3/files' && method === 'POST') {
      requestLog.push({ method, kind: 'upload' });
      folderCreated = true;
      return json({ id: 'drive-folder-id' });
    }

    // 5. List queries
    if (url.includes('/drive/v3/files?q=')) {
      requestLog.push({ method, kind: 'list' });
      if (url.includes('application%2Fvnd.google-apps.folder')) {
        return json({
          files: folderCreated
            ? [{ id: 'drive-folder-id', name: 'SpaceTabs_Data', webViewLink: 'https://drive/folder' }]
            : [],
        });
      }
      return json({
        files: storedJson
          ? [
              {
                id: 'drive-data-file-id',
                name: 'data.json',
                md5Checksum: storedMd5,
                modifiedTime,
              },
            ]
          : [],
      });
    }

    throw new Error(`Unhandled mock Drive URL: ${method} ${url}`);
  };

  return {
    handler,
    requestLog,
    getRemotePayload: (): DriveDataExport | null => (storedJson ? JSON.parse(storedJson) : null),
    setRemotePayload: (payload: DriveDataExport) => {
      folderCreated = true;
      storedJson = JSON.stringify(payload, null, 2);
      storedMd5 = md5Of(storedJson);
      internalVersion += 1;
      modifiedTime = new Date().toISOString();
    },
  };
}

async function resetLocalDb() {
  await Promise.all([
    db.spaces.clear(),
    db.tabs.clear(),
    db.tabGroups.clear(),
    db.resourceSections.clear(),
    db.resourceItems.clear(),
    db.notes.clear(),
    db.tasks.clear(),
  ]);
  await setTombstones([]);
}

describe('Full-Feature Drive Sync Stress Tests (Spaces, Tabs, Groups, Notes, Tasks, Resources)', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(async () => {
    env = installChromeMock();
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
        brave: { isBrave: async () => true },
      },
      configurable: true,
    });
    await resetLocalDb();
    await setGoogleProfile({
      id: 'u1',
      email: 'stress@example.com',
      name: 'Stress Tester',
      connectedAt: 1000,
    });
    await updateCloudSyncSettings({ enabled: true, autoSync: true, syncIntervalMinutes: 5 });
    await env.chromeMock.storage.local.set({
      [STORAGE_KEY_TOKEN]: { token: 'stress-token', expiresAt: Date.now() + 3600_000 },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stress-tests big & small actions across Spaces, Tabs, TabGroups, Notes, Tasks, Resources & Unsaved isolation', async () => {
    const drive = createMockDriveServer();
    vi.spyOn(globalThis, 'fetch').mockImplementation(drive.handler);

    // 1. Seed a local-only Unsaved session (tabs + notes + tasks + resources) + 2 Saved Spaces
    const now = 1_700_000_000_000;
    await db.spaces.bulkAdd([
      {
        id: 'unsaved-win-1',
        name: '',
        isUnsaved: true,
        order: 0,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
      {
        id: 'sp-research',
        name: 'AI Research',
        icon: '🔬',
        section: 'Academic',
        sectionOrder: 0,
        description: 'Papers & benchmarks',
        order: 0,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
      {
        id: 'sp-dev',
        name: 'Extension Dev',
        icon: '💻',
        section: 'Engineering',
        sectionOrder: 1,
        order: 1,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
    ]);

    // Unsaved local-only items (must NEVER upload to Drive and must survive every sync/pull)
    await db.tabs.add({
      id: 'unsaved-tab-1',
      spaceId: 'unsaved-win-1',
      chromeTabId: 10,
      windowId: 1,
      url: 'https://news.ycombinator.com',
      title: 'HN',
      order: 0,
      createdAt: now,
      updatedAt: now,
    });
    await db.notes.add({
      id: 'unsaved-note-1',
      spaceId: 'unsaved-win-1',
      title: 'Scratchpad',
      content: 'Local only note',
      createdAt: now,
      updatedAt: now,
    });
    await db.tasks.add({
      id: 'unsaved-task-1',
      spaceId: 'unsaved-win-1',
      text: 'Local todo',
      completed: false,
      order: 0,
      createdAt: now,
      updatedAt: now,
    });
    await db.resourceSections.add({
      id: 'unsaved-sec-1',
      spaceId: 'unsaved-win-1',
      title: 'Local Links',
      order: 0,
      updatedAt: now,
    });
    await db.resourceItems.add({
      id: 'unsaved-item-1',
      sectionId: 'unsaved-sec-1',
      title: 'Local Doc',
      url: 'https://localhost:3000',
      type: 'link',
      order: 0,
      createdAt: now,
      updatedAt: now,
    });

    // Saved Space Tabs + TabGroups + Notes + Tasks + Resources
    await db.tabs.bulkAdd([
      {
        id: 't-1',
        spaceId: 'sp-research',
        chromeTabId: 21,
        windowId: 2,
        url: 'https://arxiv.org/abs/2301.00001',
        title: 'ArXiv 1',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 't-2',
        spaceId: 'sp-research',
        url: 'https://arxiv.org/abs/2301.00002',
        title: 'ArXiv 2',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 't-3',
        spaceId: 'sp-dev',
        url: 'https://developer.chrome.com/docs/extensions',
        title: 'Chrome Extensions',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const grp1 = await createTabGroup('sp-research', 'Papers', '#8b5cf6', ['t-1', 't-2']);
    await db.notes.bulkAdd([
      {
        id: 'n-1',
        spaceId: 'sp-research',
        title: 'Summary',
        content: '- [ ] Read intro\n- [x] Check results',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'n-2',
        spaceId: 'sp-research',
        title: 'References',
        content: 'BibTeX entries',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.tasks.bulkAdd([
      {
        id: 'tk-1',
        spaceId: 'sp-research',
        text: 'Write review',
        completed: false,
        dueDate: now + 86400000,
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tk-2',
        spaceId: 'sp-research',
        text: 'Download dataset',
        completed: true,
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.resourceSections.add({
      id: 'rs-1',
      spaceId: 'sp-research',
      title: 'Datasets & Sheets',
      order: 0,
      updatedAt: now,
    });
    await db.resourceItems.bulkAdd([
      {
        id: 'ri-1',
        sectionId: 'rs-1',
        title: 'Benchmark Sheet',
        url: 'https://docs.google.com/spreadsheets/d/123',
        type: 'sheet',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ri-2',
        sectionId: 'rs-1',
        title: 'Project Spec',
        url: 'https://docs.google.com/document/d/456',
        type: 'doc',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // Initial Sync
    const initRes = await syncNow({ interactive: false, trigger: 'signin' });
    expect(initRes.success).toBe(true);
    expect(initRes.action).toBe('uploaded');

    const uploaded1 = drive.getRemotePayload()!;
    expect(uploaded1.spaces.map((s) => s.id).sort()).toEqual(['sp-dev', 'sp-research']);
    expect(uploaded1.tabs).toHaveLength(3);
    expect(uploaded1.tabs.some((t) => 'chromeTabId' in t || 'windowId' in t)).toBe(false);
    expect(uploaded1.tabGroups).toHaveLength(1);
    expect(uploaded1.notes).toHaveLength(2);
    expect(uploaded1.tasks).toHaveLength(2);
    expect(uploaded1.resourceSections).toHaveLength(1);
    expect(uploaded1.resourceItems).toHaveLength(2);

    // Next 5m tick right after upload (with Drive async version++ active): MUST do ONLY 1 meta GET, 0 downloads!
    drive.requestLog.length = 0;
    const postUploadIdle = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(postUploadIdle.action).toBe('unchanged');
    expect(drive.requestLog).toEqual([{ method: 'GET', kind: 'meta' }]);

    // 2. Execute SMALL actions (rename space, archive/restore, edit note, reorder notes, edit/delete task,
    //    edit/delete resource, rename group, move tab Saved->Unsaved):
    //    Verify NONE of these small actions schedule DRIVE_SYNC_SOON_ALARM!
    await env.chromeMock.alarms.clear(DRIVE_SYNC_SOON_ALARM);
    await renameSpace('sp-research', 'AI & Systems Research', '🧠');
    await archiveSpace('sp-dev');
    await restoreSpace('sp-dev');
    await renameTabGroup(grp1.id, 'Core Papers');
    await db.notes.update('n-1', { content: 'Updated markdown body', updatedAt: Date.now() });
    // Note reorder WITHOUT bumping updatedAt:
    await db.notes.update('n-1', { order: 1 });
    await db.notes.update('n-2', { order: 0 });
    // Delete task & resource item with proper tombstone awaiting:
    await recordTombstone('tk-2', 'tasks');
    await db.tasks.delete('tk-2');
    await recordTombstone('ri-2', 'resource_items');
    await db.resourceItems.delete('ri-2');
    // Move tab t-2 from Saved Space into local Unsaved session!
    await moveTabsToSpace(['t-2'], 'unsaved-win-1');

    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(false);

    // Next 5m scheduled alarm picks up ALL small actions in 1 direct PATCH (0 downloads!)
    drive.requestLog.length = 0;
    const smallActionsSync = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(smallActionsSync.action).toBe('uploaded');
    expect(drive.requestLog).toEqual([
      { method: 'GET', kind: 'meta' },
      { method: 'PATCH', kind: 'upload' },
    ]);

    const uploaded2 = drive.getRemotePayload()!;
    expect(uploaded2.spaces.find((s) => s.id === 'sp-research')?.name).toBe('AI & Systems Research');
    expect(uploaded2.tabGroups?.[0].title).toBe('Core Papers');
    expect(uploaded2.tabs.map((t) => t.id).sort()).toEqual(['t-1', 't-3']); // t-2 moved to Unsaved & tombstoned!
    expect(uploaded2.deletedIds.some((d) => d.id === 't-2' && d.table === 'tabs')).toBe(true);
    expect(uploaded2.tasks.map((t) => t.id)).toEqual(['tk-1']);
    expect(uploaded2.resourceItems.map((r) => r.id)).toEqual(['ri-1']);
    expect(uploaded2.notes.find((n) => n.id === 'n-2')?.order).toBe(0);

    // 3. Execute BIG actions (duplicateSpace, importSpacesFromFile, deleteSpacePermanently):
    //    Verify EACH schedules DRIVE_SYNC_SOON_ALARM!
    const dupId = await duplicateSpace((await db.spaces.get('sp-research'))!);
    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(true);

    await env.chromeMock.alarms.clear(DRIVE_SYNC_SOON_ALARM);
    const importRes = await importSpacesFromFile(
      JSON.stringify({
        space: { name: 'Imported Reading List', icon: '📖' },
        tabs: [{ title: 'MDN', url: 'https://developer.mozilla.org', order: 0 }],
        notes: [{ title: 'Imported Note', content: 'Imported body' }],
        tasks: [{ text: 'Read MDN', completed: false, order: 0 }],
        resources: [{ title: 'Docs', items: [{ title: 'Spec', url: 'https://tc39.es' }] }],
      }),
      'reading.json'
    );
    expect(importRes.success).toBe(true);
    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(true);

    await env.chromeMock.alarms.clear(DRIVE_SYNC_SOON_ALARM);
    await deleteSpacePermanently('sp-dev');
    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(true);

    // Sync after big actions
    const bigSync = await syncNow({ interactive: false, trigger: 'action' });
    expect(bigSync.action).toBe('uploaded');
    const uploaded3 = drive.getRemotePayload()!;
    expect(uploaded3.spaces.some((s) => s.id === 'sp-dev')).toBe(false);
    expect(uploaded3.spaces.some((s) => s.id === dupId)).toBe(true);
    expect(uploaded3.spaces.some((s) => s.id === importRes.createdSpaceId)).toBe(true);

    // Local Unsaved session + moved tab remain 100% intact locally!
    const localUnsavedTabs = await db.tabs.where('spaceId').equals('unsaved-win-1').toArray();
    expect(localUnsavedTabs).toHaveLength(2);
    expect(await db.notes.get('unsaved-note-1')).toBeDefined();
    expect(await db.tasks.get('unsaved-task-1')).toBeDefined();
    expect(await db.resourceItems.get('unsaved-item-1')).toBeDefined();
  });

  it('converges cleanly across two concurrent devices (Laptop A <-> Desktop B) editing Spaces, Groups, Notes, Tasks & Resources', async () => {
    const drive = createMockDriveServer();
    vi.spyOn(globalThis, 'fetch').mockImplementation(drive.handler);

    // Device A initial state
    const baseTs = Date.now() - 60_000;
    await db.spaces.add({
      id: 'sp-shared',
      name: 'Shared Project',
      order: 0,
      createdAt: baseTs,
      updatedAt: baseTs,
      isArchived: false,
    });
    await db.tabGroups.add({
      id: 'grp-shared',
      spaceId: 'sp-shared',
      title: 'Backend',
      color: '#10b981',
      order: 0,
      createdAt: baseTs,
      updatedAt: baseTs,
    });
    await db.tabs.bulkAdd([
      {
        id: 'tab-a',
        spaceId: 'sp-shared',
        groupId: 'grp-shared',
        url: 'https://api.example.com',
        title: 'API',
        order: 0,
        createdAt: baseTs,
        updatedAt: baseTs,
      },
      {
        id: 'tab-b',
        spaceId: 'sp-shared',
        url: 'https://docs.example.com',
        title: 'Docs',
        order: 1,
        createdAt: baseTs,
        updatedAt: baseTs,
      },
    ]);
    await db.notes.add({
      id: 'note-shared',
      spaceId: 'sp-shared',
      title: 'Architecture',
      content: 'v1',
      createdAt: baseTs,
      updatedAt: baseTs,
    });
    await db.tasks.add({
      id: 'task-shared',
      spaceId: 'sp-shared',
      text: 'Deploy v1',
      completed: false,
      order: 0,
      createdAt: baseTs,
      updatedAt: baseTs,
    });
    await db.resourceSections.add({
      id: 'sec-shared',
      spaceId: 'sp-shared',
      title: 'Links',
      order: 0,
      updatedAt: baseTs,
    });
    await db.resourceItems.add({
      id: 'item-shared',
      sectionId: 'sec-shared',
      title: 'Runbook',
      url: 'https://runbook.example.com',
      type: 'link',
      order: 0,
      createdAt: baseTs,
      updatedAt: baseTs,
    });

    await syncNow({ interactive: false, trigger: 'signin' });
    const deviceAMetaSnap = structuredClone(await getSyncMeta());
    const baselineRemote = structuredClone(drive.getRemotePayload()!);

    // Simulate Device B having pulled baseline, then making concurrent offline/parallel edits
    // and uploading to Drive BEFORE Device A's next sync:
    const deviceBTs = baseTs + 20_000;
    const expiredTombstoneTs = Date.now() - 35 * 24 * 60 * 60 * 1000; // >30 days old -> must be pruned!
    const deviceBRemote: DriveDataExport = {
      ...baselineRemote,
      exportedAt: deviceBTs,
      spaces: [
        ...baselineRemote.spaces,
        {
          id: 'sp-from-b',
          name: 'Created on Desktop B',
          order: 1,
          createdAt: deviceBTs,
          updatedAt: deviceBTs,
          isArchived: false,
        },
      ],
      // Device B ungrouped grp-shared (tombstoned grp-shared!) and closed tab-b:
      tabGroups: [],
      tabs: [{ ...baselineRemote.tabs[0], groupId: undefined, updatedAt: deviceBTs }],
      notes: [
        ...baselineRemote.notes,
        {
          id: 'note-from-b',
          spaceId: 'sp-shared',
          title: 'Meeting Notes',
          content: 'From B',
          createdAt: deviceBTs,
          updatedAt: deviceBTs,
        },
      ],
      tasks: [{ ...baselineRemote.tasks[0], completed: true, updatedAt: deviceBTs + 1000 }],
      deletedIds: [
        { id: 'grp-shared', table: 'tab_groups', deletedAt: deviceBTs },
        { id: 'tab-b', table: 'tabs', deletedAt: deviceBTs },
        { id: 'ancient-expired-id', table: 'tabs', deletedAt: expiredTombstoneTs },
      ],
    };
    drive.setRemotePayload(deviceBRemote);

    // Meanwhile on Device A (still holding deviceAMetaSnap):
    // User edits note-shared (newer timestamp!), adds a new resource item, and adds tab-c
    const deviceATs = baseTs + 40_000;
    await updateSyncMeta(deviceAMetaSnap);
    await db.notes.update('note-shared', { content: 'v2 edited on Laptop A', updatedAt: deviceATs });
    await db.tabs.add({
      id: 'tab-c',
      spaceId: 'sp-shared',
      url: 'https://metrics.example.com',
      title: 'Metrics',
      order: 2,
      createdAt: deviceATs,
      updatedAt: deviceATs,
    });
    await db.resourceItems.add({
      id: 'item-from-a',
      sectionId: 'sec-shared',
      title: 'Grafana',
      url: 'https://grafana.example.com',
      type: 'link',
      order: 1,
      createdAt: deviceATs,
      updatedAt: deviceATs,
    });

    // Device A runs syncNow -> detects remoteMd5 changed -> downloads, merges, and uploads merged result!
    const mergeRes = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(mergeRes.success).toBe(true);
    expect(mergeRes.action).toBe('uploaded');

    // Verify merged state on both local Dexie and remote Drive:
    expect((await db.spaces.toArray()).map((s) => s.id).sort()).toEqual(['sp-from-b', 'sp-shared']);
    expect(await db.tabGroups.count()).toBe(0); // Device B's group deletion respected
    const remainingTabs = await db.tabs.toArray();
    expect(remainingTabs.map((t) => t.id).sort()).toEqual(['tab-a', 'tab-c']); // tab-b deleted, tab-c preserved
    expect(remainingTabs.find((t) => t.id === 'tab-a')?.groupId).toBeUndefined(); // dangling groupId cleaned!
    expect((await db.notes.get('note-shared'))?.content).toBe('v2 edited on Laptop A'); // Device A newer edit won
    expect((await db.notes.get('note-from-b'))?.content).toBe('From B'); // Device B new note pulled
    expect((await db.tasks.get('task-shared'))?.completed).toBe(true); // Device B newer task toggle won
    expect((await db.resourceItems.toArray()).map((i) => i.id).sort()).toEqual([
      'item-from-a',
      'item-shared',
    ]);
    // Verify >30-day-old tombstone was automatically pruned while active tombstones remain:
    const finalTombstones = await getTombstones();
    expect(finalTombstones.map((t) => t.id).sort()).toEqual(['grp-shared', 'tab-b']);
  });

  it('verifies Force Push, Force Pull (preserving Unsaved & rebinding deleted window spaces), and concurrent tombstone/meta writes', async () => {
    const drive = createMockDriveServer();
    vi.spyOn(globalThis, 'fetch').mockImplementation(drive.handler);

    // Bind Window 1 to 'sp-doomed' (which will be absent from remote on Force Pull)
    env.chromeMock.windows.getAll = async () => [{ id: 1, type: 'normal' }];
    await db.spaces.bulkAdd([
      {
        id: 'unsaved-local',
        name: '',
        isUnsaved: true,
        order: 0,
        createdAt: 100,
        updatedAt: 100,
        isArchived: false,
      },
      {
        id: 'sp-doomed',
        name: 'Temporary Local Space',
        order: 1,
        createdAt: 100,
        updatedAt: 100,
        isArchived: false,
      },
    ]);
    await db.notes.add({
      id: 'unsaved-keep-note',
      spaceId: 'unsaved-local',
      title: 'Keep Me',
      content: 'Survives Force Pull',
      createdAt: 100,
      updatedAt: 100,
    });
    await setWindowActiveSpaceId(1, 'sp-doomed');

    // Seed remote with a completely different Saved Space
    drive.setRemotePayload({
      exportedAt: 9000,
      spaces: [
        {
          id: 'sp-restored',
          name: 'Restored From Cloud',
          order: 0,
          createdAt: 500,
          updatedAt: 500,
          isArchived: false,
        },
      ],
      tabs: [],
      tabGroups: [],
      resourceSections: [],
      resourceItems: [],
      notes: [],
      tasks: [],
      deletedIds: [],
    });

    const pullRes = await forcePullFromDrive({ interactive: true });
    expect(pullRes.success).toBe(true);
    expect(await db.spaces.get('sp-doomed')).toBeUndefined();
    expect((await db.spaces.get('sp-restored'))?.name).toBe('Restored From Cloud');
    expect((await db.notes.get('unsaved-keep-note'))?.content).toBe('Survives Force Pull');

    // Window 1 (previously bound to deleted 'sp-doomed') was cleanly rebound to an Unsaved session!
    const reboundSpaceId = await getWindowActiveSpaceId(1);
    expect(reboundSpaceId).not.toBe('sp-doomed');
    const reboundSpace = await db.spaces.get(reboundSpaceId!);
    expect(reboundSpace?.isUnsaved).toBe(true);

    // Tick right after Force Pull should be unchanged (1 metadata GET, 0 downloads, 0 uploads)
    drive.requestLog.length = 0;
    const afterPullTick = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(afterPullTick.action).toBe('unchanged');
    expect(drive.requestLog).toEqual([{ method: 'GET', kind: 'meta' }]);

    // Force Push updates baseline cleanly too
    await db.notes.add({
      id: 'n-pushed',
      spaceId: 'sp-restored',
      title: 'Pushed Note',
      content: 'Hello',
      createdAt: 600,
      updatedAt: 600,
    });
    const pushRes = await forcePushToDrive({ interactive: true });
    expect(pushRes.success).toBe(true);
    drive.requestLog.length = 0;
    const afterPushTick = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(afterPushTick.action).toBe('unchanged');
    expect(drive.requestLog).toEqual([{ method: 'GET', kind: 'meta' }]);

    // Stress concurrent tombstone & metadata writes (30 parallel operations -> 0 lost entries)
    await Promise.all([
      ...Array.from({ length: 20 }, (_, idx) => recordTombstone(`concurrent-del-${idx}`, 'tabs')),
      recordTombstones([
        { id: 'batch-1', table: 'notes' },
        { id: 'batch-2', table: 'tasks' },
      ]),
      updateSyncMeta({ folderUrl: 'https://drive/custom-url' }),
      updateSyncMeta({ lastCheckedAt: 777777 }),
    ]);

    const tombstones = await getTombstones();
    expect(tombstones).toHaveLength(22);
    const finalMeta = await getSyncMeta();
    expect(finalMeta.folderUrl).toBe('https://drive/custom-url');
    expect(finalMeta.lastCheckedAt).toBe(777777);
  });
});
