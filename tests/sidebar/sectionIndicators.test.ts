import { describe, expect, it } from 'vitest';
import {
  findOtherWindowIdForSpace,
  getOtherWindowSpaceIds,
  getSectionIndicatorState,
} from '@/components/sidebar/utils/sectionIndicators';

describe('sectionIndicators', () => {
  describe('getOtherWindowSpaceIds', () => {
    it('returns an empty set while currentWindowId is null', () => {
      const windowSpaces = new Map<number, string | null>([
        [1, 'space-a'],
        [2, 'space-b'],
      ]);

      expect(getOtherWindowSpaceIds(windowSpaces, null).size).toBe(0);
    });

    it('collects only non-null space IDs open in windows other than currentWindowId', () => {
      const windowSpaces = new Map<number, string | null>([
        [1, 'space-a'],
        [2, 'space-b'],
        [3, null],
        [4, 'space-c'],
      ]);

      const result = getOtherWindowSpaceIds(windowSpaces, 1);
      expect(result.has('space-a')).toBe(false);
      expect(result.has('space-b')).toBe(true);
      expect(result.has('space-c')).toBe(true);
      expect(result.size).toBe(2);
    });
  });

  describe('findOtherWindowIdForSpace', () => {
    it('returns null while currentWindowId is null', () => {
      const windowSpaces = new Map<number, string | null>([[1, 'space-a']]);
      expect(findOtherWindowIdForSpace(windowSpaces, null, 'space-a')).toBeNull();
    });

    it('returns the other window ID hosting the space, ignoring currentWindowId', () => {
      const windowSpaces = new Map<number, string | null>([
        [10, 'space-a'],
        [20, 'space-b'],
      ]);

      expect(findOtherWindowIdForSpace(windowSpaces, 10, 'space-a')).toBeNull();
      expect(findOtherWindowIdForSpace(windowSpaces, 10, 'space-b')).toBe(20);
      expect(findOtherWindowIdForSpace(windowSpaces, 10, 'space-missing')).toBeNull();
    });
  });

  describe('getSectionIndicatorState', () => {
    const devSpaces = [{ id: 'dev-1' }, { id: 'dev-2' }];
    const courseSpaces = [{ id: 'course-1' }, { id: 'course-2' }, { id: 'course-3' }];

    it('shows green dot only for section with activeSpaceId', () => {
      const otherIds = new Set<string>(['course-1']);
      const state = getSectionIndicatorState(devSpaces, 'dev-1', otherIds, true);

      expect(state).toEqual({
        hasActiveSpace: true,
        otherWindowSpaceCount: 0,
        hasOtherWindowSpace: false,
      });
    });

    it('shows purple dot only for section with a space open in another window', () => {
      const otherIds = new Set<string>(['course-1']);
      const state = getSectionIndicatorState(courseSpaces, 'dev-1', otherIds, true);

      expect(state).toEqual({
        hasActiveSpace: false,
        otherWindowSpaceCount: 1,
        hasOtherWindowSpace: true,
      });
    });

    it('shows both green and purple dots when a section has spaces open in this and another window', () => {
      const otherIds = new Set<string>(['dev-2']);
      const state = getSectionIndicatorState(devSpaces, 'dev-1', otherIds, true);

      expect(state).toEqual({
        hasActiveSpace: true,
        otherWindowSpaceCount: 1,
        hasOtherWindowSpace: true,
      });
    });

    it('shows both green and purple dots when the same space is open in this and another window', () => {
      const otherIds = new Set<string>(['dev-1']);
      const state = getSectionIndicatorState(devSpaces, 'dev-1', otherIds, true);

      expect(state).toEqual({
        hasActiveSpace: true,
        otherWindowSpaceCount: 1,
        hasOtherWindowSpace: true,
      });
    });

    it('counts multiple spaces open across other windows within the same section', () => {
      const otherIds = new Set<string>(['course-1', 'course-3']);
      const state = getSectionIndicatorState(courseSpaces, 'dev-1', otherIds, true);

      expect(state).toEqual({
        hasActiveSpace: false,
        otherWindowSpaceCount: 2,
        hasOtherWindowSpace: true,
      });
    });

    it('hides both indicators when showSectionActiveDot is disabled', () => {
      const otherIds = new Set<string>(['dev-2']);
      const state = getSectionIndicatorState(devSpaces, 'dev-1', otherIds, false);

      expect(state).toEqual({
        hasActiveSpace: false,
        otherWindowSpaceCount: 0,
        hasOtherWindowSpace: false,
      });
    });
  });
});
