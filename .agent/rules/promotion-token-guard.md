---
description: Prevent full reads of docs/promotion.md and other large documentation files to save tokens; require heading/keyword search and narrow line-range reads instead.
---

# Large Docs Token Guard (`docs/promotion.md` & large Markdown files)

## Scope

Apply this rule to large documentation files in this repository:
- `docs/promotion.md`
- `docs/salesupport.md`
- `CLAUDE.md`
- `AGENTS.md` (when manually reading additional sections beyond what is already in context)
- Any other Markdown doc in `docs/` or repo root larger than ~50 KB or ~300 lines (e.g. `docs/database.md` or future feature docs as they grow).

## Rules

- **Never read the entire file** in a single call or across broad line ranges when the full file is not strictly required.
- **Inspect headings first:** List section headings (e.g. `rg -n '^#' <file>`) first to map the structure and spot any rules/constraints/ข้อห้าม sections so critical guardrails are not missed.
- **Search before opening lines:** Use text or grep search with specific keywords, promotion names, codes, table/RPC names, or section headings before viewing any lines.
- **Read narrow line ranges only:** Open only the matching line ranges plus a small context window (around 15–30 lines per match, as Thai prose lines in these docs are long).
- **Avoid broad parallel reads:** Do not read multiple large blocks of these files in parallel unless strictly needed to answer a specific question.
- **Summarize findings briefly:** When quoting or referencing information from these files, cite the file path, section heading, or line range rather than pasting large blocks back into the context.
