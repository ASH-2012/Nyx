# Nyx Morning Report — Express.js Autonomous Night Shift

**Generated:** 2026-12-21T13:51:01.487Z  
**Log Window:** `2026-12-21T02:45:41.691Z` → `2026-12-21T13:38:43.548Z`  

## Executive Summary

| Metric | Result |
| :--- | :--- |
| **Shift Duration** | **10h 53m (Unattended)** |
| **Verified Fixes** | **13** (all passed 1,290 Express.js unit tests + static gate) |
| **Needs Your Attention** | **2** (rolled back cleanly; `master` untouched) |
| **Remaining in Queue** | **0** |
| **SIGKILL Crash Recoveries** | **0** (0 finished tasks repeated) |
| **Local GPU Failovers (Ollama)** | **1** (automatic cloud-to-local fallback) |

## Needs Your Attention (2)

| File & Line | Sonar Rule | Why It Escalated |
| :--- | :--- | :--- |
| `test/view.js:9` | `javascript:S1848` | Unknown error |
| `test/app.router.js:990` | `javascript:S6671` | Unknown error |

## Verified Fixes Ready for Review (13)

| File & Line | What Nyx Fixed | Sonar Rule | Branch | Verification |
| :--- | :--- | :--- | :--- | :--- |
| `examples/search/index.js:77` | Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator. | `javascript:S9383` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.route.js:93` | Expected the Promise rejection reason to be an Error. | `javascript:S6671` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.route.js:160` | Expected the Promise rejection reason to be an Error. | `javascript:S6671` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:1053` | Expected the Promise rejection reason to be an Error. | `javascript:S6671` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `examples/markdown/index.js:20` | Simplify this regular expression to reduce its runtime, as it has super-linear performance due to backtracking. | `javascript:S8786` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:412` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:372` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:308` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:324` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:340` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:356` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `test/app.router.js:388` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `javascript:S2871` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |
| `examples/view-constructor/index.js:17` | Simplify this regular expression to reduce its runtime, as it has super-linear performance due to backtracking. | `javascript:S8786` | `nyx/fix-AaKIFQ...` | 1,290 tests + Static Gate |

## Resilience & Failover Audit

- **Cloud-to-Local Failover** (`2026-12-21T02:55:50.696Z`): Cloud tiers exhausted; automatically failed over to local Ollama (`qwen2.5-coder:7b`) and patched `examples/search/index.js`.
