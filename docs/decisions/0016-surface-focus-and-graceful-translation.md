# 0016 Surface focus and graceful translation

Date: 2026-12-07 · Status: accepted

```
                  UNIVERSAL BLOCK (Authored as Web in Agility)
                                      │
                                      ▼
        ┌──────────────────────────────────────────────────────────┐
        │  STAGE 1 · SAFE CHECKPOINT (Deterministic Guardrails)    │
        │  Structured in art + sophisticated logical reader order  │
        └─────────────────────────────┬────────────────────────────┘
                                      │  (reversible anchor)
                                      ▼
        ┌──────────────────────────────────────────────────────────┐
        │  STAGE 2 · CREATIVE ENDEAVOUR (Translate With Taste)     │
        │  Medium-native craft — spiritually 1:1 to author intent  │
        └─────────────────────────────┬────────────────────────────┘
                                      ▼
          Tier 1 (now):   Web · Email · TUI
          Tier 2 (next):  Markdown (+SVG) · PDF / Print · Word (DOCX) · EPUB
```

## Context

The heart of Barkpark is a single editor (`agility-editor`) whose Universal Block format transcends surfaces gracefully. Over time, work in `portable-doc` risked drifting into an unbounded catalog of long-tail wiki dialects and config-file parsers (`PmWiki`, `XWiki`, `POD`, `txt2tags`, `Markua`, `Podfile`, config formats, and similar format-requirement checklists) that dilute focus away from the surfaces authors and readers actually inhabit.

## Decision

1. **`portable-doc` serves the Universal Block and Agility Editor — zero format bloat.** Authors create natively as **Web** in Agility Editor (1:1 WYSIWYG, canvas elements bound to document fields, dynamic field creation, shapeable from page builder to Word-like document editor). PortableDoc keeps the underlying block model clean, portable, and easy to transform without rigid format bloat.
2. **Strict two-tier surface scope:**
   - **Tier 1 (focus now):** **Web**, **Email**, and **TUI**.
   - **Tier 2 (after Tier 1):** **Markdown** (hybrid native `.md` + selective SVGs), **PDF / Print**, **Word (DOCX)**, and **EPUB**.
   - Esoteric wiki dialects, config parsers, and sprawling converter matrices are out of scope.
3. **Two-stage adaptation (Safe Checkpoint before Creative Endeavour) with shared aspect-ratio learning:**
   - **Stage 1 — Safe Checkpoint:** deterministic transforms and guardrails always land a surface on a guaranteed-decent, reversible checkpoint structured in both **art** (rhythm, hierarchy, spacing, focal balance) and **sophisticated logical order for a reader** (semantic flow and intact document-field bindings).
   - **Stage 2 — Creative Endeavour:** from that Safe Checkpoint, humans and taste-translation agents are encouraged to refine the target surface for its medium through an **iterative visual side-by-side inspection loop** (render beside the canonical Web source, visually inspect, critique honestly, refine, repeat) — striving for real 1:1 where the aspect ratio allows, sharing behavioural principles across surfaces of alike aspect ratio (Wide: Web ↔ TUI; Columnar sheet: Email ↔ Hybrid Markdown ↔ PDF/Word; Compact: Phone Web ↔ Mobile Email ↔ Narrow TUI ↔ EPUB), and applying taste over dogma: if a literal flourish would look ridiculous on a medium, omit it cleanly or reinterpret it in a genuinely charming, medium-native way (e.g., crisp TrueColor half-block pixel art in TUI; native `.md` prose with selective embedded SVGs in Markdown, never an all-SVG document).

Companion decision: `agility-editor/docs/decisions/0008-universal-block-and-graceful-surface-translation.md`.

## Considered

- **Unbounded mechanical format matrix.** Rejected: rigid lowest-common-denominator conversions degrade craft on real surfaces while esoteric parsers consume maintenance and review budget.
- **Unconstrained agent rewrites without a checkpoint.** Rejected: creative adaptation works best when anchored to a guaranteed-decent, reversible Stage 1 Safe Checkpoint that preserves art guardrails, reader logic, and document-field bindings.
