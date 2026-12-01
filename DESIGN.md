# Cloud Wine — design

Read this before any UI work. Set 2026-11-30.

## Name
- **Cloud Wine.** Always two words, both capitalised. Never "CloudWine".
- A double up-arrow may appear as a small in-app detail (for example the add-a-bottle button). It is optional and never a logo.

## Wordmark
- "Cloud Wine" in **Parisienne** (Google Fonts, OFL). Burgundy on Canvas, or Canvas on Burgundy.
- Script is for the wordmark and at most one display heading per screen. Never for body text, labels, buttons or data.
- Minimum wordmark height 20px. Below that use the CW fallback.

## App icon
- Rounded square, Burgundy fill, "Cloud" over "Wine" stacked on two lines in Parisienne, Canvas colour, leading about 0.95.
- 32px and under (browser tab icon, notification badge): "CW" in Parisienne, Canvas on Burgundy.

## Palette
| Token | Hex | Use |
|---|---|---|
| Burgundy | `#6B1F3A` | Primary: wordmark, icon, primary buttons, key headings |
| Sky | `#4A6FA5` | Secondary: links, selected states, map accents |
| Mist | `#C9D8EA` | Borders, chips, quiet fills |
| Canvas | `#F3F6FA` | Page background |
| White | `#FFFFFF` | Cards and sheets |
| Ink | `#1E2430` | Body text |

Light mode is the default. Dark mode uses Ink-family backgrounds and Canvas text. All text meets WCAG AA.

### Drinking status
Always a word plus colour, never colour alone.
| Status | Meaning | Colour |
|---|---|---|
| Hold | Too young | Sky `#4A6FA5` |
| Ready | Inside the window | Green `#3F7D5A` |
| Peak | At its best now | Burgundy `#6B1F3A` |
| Drink up | Near the end of the window | Amber `#B7791F` |
| Past | Window has closed | Grey `#6B7280` |

### Confidence
High / Medium / Low as a word with three, two or one filled dots. No colour coding.

## Type
- Display: Parisienne (wordmark and rare headings).
- UI and body: **DM Sans**. Numbers use tabular figures.

## Voice
- Airy, warm, a little playful. A household's wine list, not a collector's ledger.
- Plain language: "Drink by 2031", not "Terminal maturity 2031".
- Honest about uncertainty: every window shows its confidence and a one-line reason.
- Sentence case. No exclamation marks in system copy.

## Layout
- Phone first: used standing at the cabinet, one-handed. Tap targets at least 44px. Camera is one tap from home.
- Generous white space, 12–16px corners, hairline Mist borders, no heavy shadows.
- Label photos are the visual content; chrome stays quiet around them.
