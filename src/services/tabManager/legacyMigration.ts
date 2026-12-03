import { db } from '@/db';
import { UNSAVED_SPACE_ID } from '@/db/schema';
import { decodeRealUrl } from '@/utils/urlFilter';
import { recoverOrphanedContent } from '@/services/spaces/unsavedSessions';

/**
 * Migrates any legacy tabs, notes, tasks, or resource sections stored with
 * spaceId '__unsaved__' into an active unsaved space, and recovers any orphaned content.
 */
export async function migrateLegacyUnsavedTabs(): Promise<void> {
  try {
    const [legacyTabs, legacyGroups, legacyNotes, legacyTasks, legacySections] = await Promise.all([
      db.tabs.where('spaceId').equals(UNSAVED_SPACE_ID).toArray(),
      db.tabGroups.where('spaceId').equals(UNSAVED_SPACE_ID).toArray(),
      db.notes.where('spaceId').equals(UNSAVED_SPACE_ID).toArray(),
      db.tasks.where('spaceId').equals(UNSAVED_SPACE_ID).toArray(),
      db.resourceSections.where('spaceId').equals(UNSAVED_SPACE_ID).toArray(),
    ]);

    if (
      legacyTabs.length > 0 ||
      legacyGroups.length > 0 ||
      legacyNotes.length > 0 ||
      legacyTasks.length > 0 ||
      legacySections.length > 0
    ) {
      let targetSpace = await db.spaces
        .filter((s) => !!s.isUnsaved && !s.isArchived)
        .first();

      const now = Date.now();
      if (!targetSpace) {
        const id = crypto.randomUUID();
        targetSpace = {
          id,
          name: '',
          isUnsaved: true,
          order: now,
          createdAt: now,
          updatedAt: now,
          isArchived: false,
        };
        await db.spaces.add(targetSpace);
      }

      if (legacyTabs.length > 0) {
        const existingInTarget = await db.tabs
          .where('spaceId')
          .equals(targetSpace.id)
          .toArray();
        const existingUrls = new Set(existingInTarget.map((t) => decodeRealUrl(t.url)));
        const existingChromeTabIds = new Set(
          existingInTarget
            .map((t) => t.chromeTabId)
            .filter((id): id is number => typeof id === 'number')
        );

        for (const lt of legacyTabs) {
          const realUrl = decodeRealUrl(lt.url);
          if (
            (lt.chromeTabId && existingChromeTabIds.has(lt.chromeTabId)) ||
            existingUrls.has(realUrl)
          ) {
            await db.tabs.delete(lt.id);
          } else {
            existingUrls.add(realUrl);
            if (lt.chromeTabId) existingChromeTabIds.add(lt.chromeTabId);
            await db.tabs.update(lt.id, { spaceId: targetSpace.id });
          }
        }
      }

      if (legacyNotes.length > 0) {
        await Promise.all(
          legacyNotes.map((n) => db.notes.update(n.id, { spaceId: targetSpace!.id, updatedAt: now }))
        );
      }

      if (legacyTasks.length > 0) {
        await Promise.all(
          legacyTasks.map((t) => db.tasks.update(t.id, { spaceId: targetSpace!.id, updatedAt: now }))
        );
      }

      if (legacySections.length > 0) {
        await Promise.all(
          legacySections.map((s) =>
            db.resourceSections.update(s.id, { spaceId: targetSpace!.id, updatedAt: now })
          )
        );
      }
      if (legacyGroups.length > 0) {
        await Promise.all(
          legacyGroups.map((g) => db.tabGroups.update(g.id, { spaceId: targetSpace!.id, updatedAt: now }))
        );
      }
    }

    // Sanitize any stored tab records whose URL still contains /suspended.html
    const allStoredTabs = await db.tabs.toArray();
    for (const st of allStoredTabs) {
      if (st.url && st.url.includes('/suspended.html')) {
        const clean = decodeRealUrl(st.url);
        if (clean && clean !== st.url) {
          await db.tabs.update(st.id, { url: clean });
        }
      }
    }

    await recoverOrphanedContent();
  } catch (err) {
    console.warn('Error migrating legacy unsaved tabs:', err);
  }
}
