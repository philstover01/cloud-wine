# Cloud Wine — roadmap v1 (approved 2026-11-30)

Open-source, self-hosted wine cellar app for a household. The working queue is `docs/ops/QUEUE.md`; this file is the shape of the product.

| Phase | Outcome |
|---|---|
| 0. Foundations | Scaffold, AI provider seam, Sign in with ChatGPT, running on the owner's machine |
| 1. Capture | Photograph bottles, AI reads the label, you confirm |
| 2. Research | Drinking windows with confidence, reasons and sources; re-run anytime |
| 3. Cellar | Inventory sorted by urgency, mark consumed, full log |
| 4. Map | Every wine pinned by where it is from |
| 5. Sommelier | "What should we open?" for a dinner or event |
| 6. Open-source polish | Self-host guide, demo mode, import from other apps |

## Confidence ladder
1. Published window for this exact wine and vintage → High
2. The wine in other vintages, adjusted for vintage reputation → Medium
3. Grape, appellation, quality tier, and how the vintage went in the region → Low to Medium
4. Broad style rules from what is on the label → Low

Every result stores its rung, confidence, a one-line reason, and source links. Lower rungs give wider windows. Any date can be overridden by hand.

## Principles
- The AI runs on the signed-in person's own ChatGPT plan. One person's plan is never used for another person's requests.
- Data stays on the owner's machine: one SQLite file and a photo folder.
- Everything works against a stub provider, so the app can be built, tested and demoed without signing in.

## Out of scope for v1
Cabinet slot map, valuations, social features, marketplace, barcode scanning, native app-store apps.
