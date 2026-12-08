# Stage 2 Production React — Design Guidance Brief

- **Status:** Checkpoint 1 **APPROVED** (`2026-12-06 18:07 +08:00`)
- **Authoritative UI/UX Reference:** [`option-hybrid-v33.html`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-hybrid-v33.html) (refinement notes: [`V32_FINAL_REFINEMENT_NOTES.md`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/design/V32_FINAL_REFINEMENT_NOTES.md))
- **Scope:** Authoritative recommendations for delegated **Decision 2** & **`UX-POLISH-01`**, prototype cleanup checklist, and `v0.5.7` token/class reuse.

---

## 1. Decision 2 — Adaptive Split View Threshold (`ResizeObserver`)

**Rule:** Never derive `split` vs. `overlay` from `window.innerWidth`. Inside ReportPortal `service-ui:5.15.6`, the embedded plugin iframe deducts RP’s left navigation rail (`~48 px` collapsed / `~200 px` expanded) plus outer padding. Observe the **actual rendered modal body canvas** (`.fte-canvas`) via `ResizeObserver`, coalesced through `requestAnimationFrame` (with `cancelAnimationFrame` on unmount and an initial `getBoundingClientRect().width` check on mount to prevent first-frame flicker).

- **Minimum pane comfort floors:**
  - **Left execution list:** `>= 384 px` (`clamp(384px, 36%, 520px)` in Split) so titles, status+defect, `#launchId` + time, `testCaseId`/`paramsLabel`, and `L`/`C` micro-tags stay scannable.
  - **Right `EvidenceInspector`:** `>= 680 px` (target `>= 740 px`) for `~75–90 ch` logs, inline status+timing ribbon, and a single-line sticky action footer.
- **Recommended container thresholds (with `40 px` hysteresis to stop edge flicker when resizing or toggling RP’s sidebar):**
  - Enter **`split`** when `canvasWidth >= 1140 px`; drop back to **`overlay`** (`min(760px, 94%)` right slide-over + scrim) when `canvasWidth < 1100 px`. *(Initial mount threshold: `1120 px`.)*
  - Inside **`expand`** deep-read mode: use 2-column grid (`minmax(0, 1.52fr) minmax(0, 1fr)`) when `canvasWidth >= 1000 px`; stack 1-column below `1000 px`.
  - Browse `Differentiating tags` column: render up to `2L + 2C` chips when `canvasWidth >= 1220 px`; `1L + 1C` below `1220 px`.
- **Expected behavior across environments:**

| Host Environment | Est. Canvas Width | Mode |
| --- | --- | --- |
| `1920×1080` / `1728×1117` (standalone or RP iframe) | `1460–1600 px` | `split` |
| `1440×900` standalone · RP iframe (collapsed / expanded rail) | `~1380` / `~1330` / `~1190 px` | `split` |
| `1280×720` standalone | `~1230 px` | `split` |
| `1280×720` inside RP iframe (`200 px` rail open) | `~1040 px` | `overlay` |
| `1440×900 @ 125%` (`1152 CSS px`) / `1280×720 @ 125%` (`1024 CSS px`) | `~1108` / `~1014 px` | `overlay` |

- **State invariance:** Transitions between `split ↔ overlay` must **never** re-query or lose `selectedTarget (project, launchId, itemId)`, `inspectorStepError`, uncommitted draft filters, current page, or full-table `savedScrollTop`.

---

## 2. `UX-POLISH-01` — Adaptive Inspector Composition (Short vs. Long Evidence)

To eliminate the *"slightly wide / cavernous"* feel on sparse executions without jarring layout jumps during rapid `J`/`K` stepping:

1. **Keep the outer Split divider & left text edge rock-steady while stepping:** Do **not** shift the left/right pane border or center-jump the heading between rows. Instead, rebalance wide-screen Split slightly toward the list (`clamp(384px, 36%, 520px)`) and cap Split sheet width at **`min(96vw, 1600px)`** (Browse may stay `min(96.5vw, 1680px)`).
2. **Drive inner reading measure from evidence density (`data-evidence-density`):**
   - **`compact` (0–4 log lines, longest line `<= 110` chars, no retries):** Cap metadata cards, header, mismatch banner, and log card at **`max-width: 800px`** (`padding-inline: clamp(18px, 2.8vw, 36px)`). Keep zero-log state as a slim single-line muted placeholder (`padding: 12px 16px`), never a tall empty dark slab. On `paneWidth >= 900px`, optionally pair `Case/Launch tags` beside `Suite path` in a compact 2-col row (`minmax(0, 1.3fr) minmax(0, 1fr)`) so short evidence reads as one tight dossier.
   - **`standard` / `rich` (`>= 5` log lines, stack traces, JSON/XML diffs, any line `> 110` chars, or `hasRetries`):** Expand inner reading measure smoothly to **`max-width: 980px`** (unified right edge across header, banner, cards, and dark log box; optional `transition: max-width 140ms var(--ease-ui)`). Give `.fte-log-body` `max-height: clamp(240px, 44vh, 460px)` with **`Wrap lines / No wrap`** toggle + right-edge fade gradient when overflowing horizontally.
   - **`expand` mode (`E` key):** Unconstrained full-sheet 2-column reading canvas (`minmax(0, 1.52fr) minmax(0, 1fr)`), reserving tall vertical log height for 20+ line stack traces and structured payloads.
3. **Structured timing & retry economy:** Retain single-line `Duration X · Single attempt` inside the status ribbon when `retries.length === 0`; show `Final / Cumulative / Retry overhead` + native retry attempt list **only** when `hasRetries === true`.

---

## 3. Prototype-Only Harness Elements — MUST Remove in Production React

Strip all simulator scaffolding before shipping:
- Top `MOCK PROTOTYPE · V3` harness bar (`[data-testid="proto-harness-bar"]`, `--harness-h: 30px` offset) and inline/floating `V3 bar` restore pill (`proto-harness-restore`).
- Inter-prototype navigation links (`Hub`, `V3.2 Final`, `V3.2.1 base`, `Option A/B/C`).
- `State:` simulator dropdown (`proto-state-select`), including runtime-only `consec_unavail` / `EXTRA_UNAVAIL` overlay.
- `Preset:` scenario dropdown (`proto-scenario-select`) and `No suggestions` toggle (`proto-nosuggest-toggle`).
- Footer disclosure text `"Mock dataset (324 simulated rows)"` (`sum.mockNote`).
- Placeholder `#rp-mock/...` links — wire real backend `rpItemUrl` / `rpLaunchUrl` deep links (`rel="noopener noreferrer"` when opening new tabs).
- Debug globals (`window.__FTE_V3_STATE__`, `window.__FTE_V33_HELPERS__`) and `file://` URL boot harness params (`?state=`, `?preset=`, `?harness=`).

---

## 4. `v0.5.7` Production Tokens & CSS Reuse

Reuse existing **Precision Editorial Slate** files in `prototype/src/styles/` directly (do **not** duplicate base palettes):
- **`tokens.css`:** Surfaces (`--bg`, `--surface`, `--surface-2`, `--surface-3`, `--sunken`), hairlines (`--line`, `--line-2`), text (`--ink`, `--ink-2`, `--ink-3`, `--ink-4`), actions (`--btn-primary-bg`, `--btn-primary-hover`, `--btn-primary-fg`, `--slate`, `--accent`, `--wash`, `--wash-border`), semantics (`--critical*`, `--attention*`, `--stale*`, `--green*`, `--plum*`).
  - *Contrast note:* Production `tokens.css` defines `--ink-3: #607286` (vs. `#506276` in prototype `shared-tokens.css`). Verify WCAG AA `>= 4.5:1` for muted `10.5–11px` labels on `--surface-2` / `--sunken` and add scoped two-level tag tokens (`--ltag-*` cobalt, `--itag-*` plum, `--draft-*` dashed amber). Keep mismatch `Requested` pill contrast `>= 7:1` in Dark Mode (`#9b241c` bg / `#ffffff` fg, NOT `#f3958c` on `#ffffff`).
- **`project.css`:** `.pj-root` (set `inert` + `aria-hidden="true"` while modal is open), `.pj-ctx-search`, `.pj-ctx-select`, `.pj-btn-tool`, `.pj-pill` status tones, `.pj-drawer*` / `.pj-insp-*` / `.pj-attr-chip` / `.pj-kv-grid` primitives inside `EvidenceInspector.tsx` (modeled cleanly with `mode="search_preview"` suppressing unavailable full-launch cardinality & history grids).
- **`detail.css`:** `.state-badge--*` & `.banner--unavailable` grammar for inline `403`/`404`/`evidence_unavailable` and Target-Mismatch notices.
