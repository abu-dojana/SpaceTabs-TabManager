# Fix Tabs Header Overflow & Declutter Batch Action Bar

## Goal Description

When tabs are selected in [TabsView.tsx](file:///d:/tab-manager/src/components/canvas/TabsView.tsx), the single-row header currently tries to render `📁 Tabs (9)` alongside `9 selected`, `Deselect all`, six action buttons, and the `⋮` three-dot menu (~`845px` of non-wrapping items).
- Even with the Right Floating Panel closed, `(9)` collides directly with `9 selected` (`(9)9 selected`), and two saturated neon buttons (`Group` in solid purple + `Move to` in solid blue) compete visually.
- When the **Right Floating Panel** is open (narrowing the center card to ~`580px`), Tailwind's `hidden sm:inline` media query does **not** collapse button text because `sm:` checks the full browser window width rather than the card width—pushing the Trash button and `⋮` three-dot menu right outside the `.tab-manager-card` border.

This plan fixes the overflow permanently and declutters the selection bar while keeping **0px vertical layout shift** when checking tabs.

---

## User Review Required

> [!IMPORTANT]
> **Why `ResizeObserver` instead of CSS `container-type: inline-size`:**
> Dropdowns inside the header (`Group`, `Move to`, `⋮`) use [useFixedPopover.ts](file:///d:/tab-manager/src/hooks/useFixedPopover.ts), which positions menus with `position: fixed` relative to viewport coordinates (`window.innerWidth` / `getBoundingClientRect()`). Applying CSS `container-type: inline-size` on `.tab-manager-card` would create a CSS containment context that breaks `position: fixed` offsets. Measuring the card's live pixel width with a lightweight `ResizeObserver` gives true card-width responsiveness (`isCompactCard = cardWidth < 680`) without affecting popover positioning.

---

## Proposed Changes

### 1. Contextual Header Swap & Pinned `⋮` Menu

#### [MODIFY] [TabsView.tsx](file:///d:/tab-manager/src/components/canvas/TabsView.tsx)
1. **Left Slot — Contextual Swap (eliminates `(9)9 selected` collision & saves ~`100px`):**
   - Keep the master checkbox anchored in the exact same spot at the far left.
   - **When `selectedTabIds.size === 0`:** Show `<Folder /> <h2>Tabs</h2> <span>({tabs.length})</span>`.
   - **When `selectedTabIds.size > 0`:** Swap `📁 Tabs (9)` in-place for a clean selection status group:
     - Pill badge: `{selectedTabIds.size} selected`
     - Action link: `Deselect` (when all selected) or `Select all ({tabs.length})` + `×` clear button (when partially selected).
2. **Card-Width `ResizeObserver` (`isCompactBar`):**
   - Observe `cardRef` on `.tab-manager-card` and set `isCompactBar = width > 0 && width < 680`.
3. **Right Slot — Overflow-Safe Flex + Pinned `⋮` Menu:**
   - Wrap the right controls in `<div className="flex items-center justify-end gap-1.5 min-w-0 flex-wrap">` with a subtle vertical divider (`h-4 w-px bg-slate-800`) before `<TabsContainerMenu />` when batch actions are shown, ensuring `⋮` never overflows outside `.tab-manager-card` at any width.

```tsx
{/* Left: Master Checkbox + Contextual Title / Selection Status */}
<div className="flex items-center gap-2.5 flex-shrink-0">
  {tabs && tabs.length > 0 && (
    <input
      type="checkbox"
      checked={allSelected}
      ref={(el) => {
        if (el) el.indeterminate = selectedTabIds.size > 0 && !allSelected;
      }}
      onChange={handleSelectAllToggle}
      className="cursor-pointer"
      title={allSelected ? 'Deselect all' : 'Select all'}
    />
  )}

  {selectedTabIds.size > 0 ? (
    <div className="flex items-center gap-2">
      <span className="px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/25 text-xs font-semibold text-blue-400 whitespace-nowrap">
        {selectedTabIds.size} selected
      </span>
      {!allSelected && tabs && (
        <button
          type="button"
          onClick={handleSelectAllToggle}
          className="text-[11px] text-slate-400 hover:text-slate-200 transition whitespace-nowrap"
        >
          All ({tabs.length})
        </button>
      )}
      <button
        type="button"
        onClick={clearSelectedTabs}
        className="text-[11px] text-slate-400 hover:text-slate-200 transition whitespace-nowrap"
      >
        {allSelected ? 'Deselect' : 'Clear'}
      </button>
    </div>
  ) : (
    <>
      <Folder className="w-5 h-5 text-blue-400" />
      <h2 className="text-base font-semibold text-slate-100">Tabs</h2>
      {tabs && <span className="text-xs text-slate-400 font-medium">({tabs.length})</span>}
    </>
  )}
</div>
```

---

### 2. Decluttered Hierarchy & Shorter Labels in `TabBatchBar`

#### [MODIFY] [TabBatchBar.tsx](file:///d:/tab-manager/src/components/canvas/TabBatchBar.tsx)
1. **Remove duplicated count/select text** from `TabBatchBar` (now cleanly displayed on the left side of the header).
2. **Shorten wording:**
   - `"Open in New Window"` → **`"New Window"`**
   - `"Close from Strip"` → **`"Close Strip"`** (retaining full tooltip `"Close selected tabs from top tab strip (keep saved in space)"`).
3. **Calm, unified button styling (fix purple + blue clash):**
   - Restyle `Group` from solid neon purple (`bg-violet-600`) to match the calm secondary toolbar pills (`bg-slate-800 hover:bg-violet-500/20 border border-slate-700/60 hover:border-violet-500/40 text-slate-200 hover:text-violet-300` with `<Layers className="w-3 h-3 text-violet-400" />`), leaving **`Move to`** as the single primary accent button.
4. **Card-aware compact mode (`isCompact` prop):**
   - When `isCompact` is `true` (e.g., when the Right Floating Panel narrows the card below `680px`), collapse `Open Here`, `New Window`, and `Close Strip` to crisp icon-only buttons (`p-1.5`) with full tooltips—reducing the right action cluster to ~`265px` so everything fits on a single roomy row with `⋮` anchored inside the card.

---

## Verification Plan

### Automated Checks
```powershell
npm run check
npm run build
```

### Manual Verification
1. **Idle state (`0` selected):** Verify `[ ] 📁 Tabs (9)` on the left and `[+ Group] [⋮]` on the right look clean in both Dark and Light palettes.
2. **All tabs selected (Right Floating Panel closed):** Verify `📁 Tabs (9)` swaps cleanly to `9 selected · Deselect` with zero text collision, `"New Window"` wording, unified calm button colors, and `⋮` anchored inside the right edge.
3. **All tabs selected + Right Floating Panel OPEN:** Verify `Open Here`, `New Window`, and `Close Strip` smoothly switch to compact icon buttons, keeping the entire bar on one line inside `.tab-manager-card` without pushing Trash or `⋮` out of bounds, and verify all dropdown popovers (`Group`, `Move to`, `⋮`) align accurately.
