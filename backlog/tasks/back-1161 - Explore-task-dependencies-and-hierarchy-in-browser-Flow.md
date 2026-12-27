---
id: BACK-1161
title: Explore task dependencies and hierarchy in browser Flow
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T00:30:47Z'
updated_date: '2026-12-27T00:31:10Z'
field_updated_at:
  status: '2026-12-27T00:31:10.723Z'
  content: '2026-12-27T00:31:10.723Z'
labels: []
dependencies: []
ordinal: 701000
workflow_history:
  - at: '2026-12-27T00:30:48Z'
    status: In Progress
  - at: '2026-12-27T00:31:10Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3], dod: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Make large task graphs easier to navigate and let reviewers distinguish blocking dependencies from parent and subtask relationships.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Navigate the overview at different zoom levels while preserving task positions when changing line colors.
- [x] #2 Focus a task to inspect dependencies, dependents, parent and subtasks, then return to the previous view.
- [x] #3 Trace connections by hovering or locking a legend entry, including on shared tracks.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 bun run check:types passes when TypeScript touched
- [x] #2 bun run check . passes when formatting/linting touched
- [x] #3 bun test (or scoped test) passes
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Use a virtualized overview and a temporary focus layout. Share route geometry across color modes and test both individual projects and workspace views.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added a zoomable Flow overview, a separate task focus view, and an interactive connection legend. Verified color modes in both themes on a 500-task graph and tested legend selection on a 1,000-task graph. The four affected browser and routing suites passed 124 tests.
<!-- SECTION:FINAL_SUMMARY:END -->
