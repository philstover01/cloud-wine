# Bringing in a cellar from another app

Cloud Wine can read a cellar exported as a CSV file from **CellarTracker** or **InVintory**. Open **Bring in a cellar from another app** (on "Add a bottle by hand" and under the full log, or go to `/import`), choose the file, look over what was read, then add it. Nothing is saved until you press the button.

What comes in: each wine (producer, name, vintage, appellation, region, country, grapes, colour, style) and how many bottles of it are in the cellar. Each wine new to the list then has its drinking window researched in the background, like any other new wine.

What does not come in: prices, bottle sizes, storage locations, purchase dates, notes, scores, the other app's own drinking windows, and bottles already drunk. Magnums and half bottles count as bottles of the same wine.

## Getting the file

- **CellarTracker**: export your cellar ("My Cellar" list) as a comma-separated file. Either the one-row-per-wine list (with a `Quantity` column) or the one-row-per-bottle list works.
- **InVintory**: export your collection as CSV, grouped by bottle or by label.

A file may separate fields with commas, semicolons or tabs, and may be UTF-8 or Windows-1252. One file can hold up to 5,000 bottles and about 2 MB of text; split a bigger one.

## Duplicates

A wine is the same wine when its producer, name and vintage match, ignoring case, accents, punctuation and spacing ("Château d'Ormée" is "chateau d ormee").

- **Rows of the same wine within a file** become one wine, with their bottles added up.
- **A wine already on your list** is shown under "Already on your list" and left as it is, so bringing the same file in twice adds nothing the second time. Tick "Add their bottles as well" to add the file's bottles to those wines.

## Column mapping

Headings are matched without regard to case, spaces or punctuation (`Wine Name` and `winename` are the same). The first heading found in each list is used. Every other column is ignored. The mapping lives in `lib/import/read.ts`; keep this page in step with it.

### CellarTracker

Recognised by an `iWine` column, or a `Wine` column beside `Locale`, `MasterVarietal` or `SortProducer`.

| Cloud Wine | CellarTracker column | Notes |
|---|---|---|
| Producer | `Producer` | Required. |
| Wine | `Wine` | The producer is taken off the front. If nothing is left, `Designation`, then `Vineyard`, then `Appellation`, then `Varietal` is used. |
| Vintage | `Vintage` | `1001` (CellarTracker's non-vintage), `NV` or empty is non-vintage. |
| Bottles | `Quantity` | With no such column, each row is one bottle. A row with `0` is left out. |
| Appellation | `Appellation` | |
| Region | `Region` | `SubRegion` is not brought in. |
| Country | `Country` | |
| Grapes | `Varietal`, else `MasterVarietal` | Split on commas; a blend's name ("Red Bordeaux Blend") is dropped. |
| Colour | `Color`, `Type` | Red, white, rosé or orange. |
| Style | `Category`, `Type` | Sparkling, fortified, sweet (Sweet/Dessert), off-dry, or still (Dry). |

`Unknown` in any column counts as empty.

### InVintory

Recognised by a `Wine Name`, `Storage Name`, `Bottle Code`, `Market Price` or `Drink Window` column.

| Cloud Wine | InVintory column (first found) | Notes |
|---|---|---|
| Producer | `Producer`, `Winery` | Required. |
| Wine | `Wine Name`, `Wine`, `Name`, `Label` | The producer is taken off the front if it is there. |
| Vintage | `Vintage`, `Year` | `NV` or empty is non-vintage. |
| Bottles | `Quantity`, `Qty`, `Bottles`, `Count` | Present when grouped by label. Grouped by bottle, each row is one bottle. |
| Appellation | `Appellation`, `Sub Region` | |
| Region | `Region` | |
| Country | `Country` | |
| Grapes | `Grapes`, `Grape`, `Varietal`, `Variety` | Split on commas or semicolons. |
| Colour and style | `Wine Type`, `Type`, `Color`, `Style` | "Red" gives the colour; "Sparkling", "Dessert", "Fortified" give the style. |

InVintory does not publish its exact column headings, so these were written from its description of the export and are matched loosely. If your file is not read as expected, "How the columns were read" on the screen shows what was found; please open an issue with the heading line of your file (no wines needed).

### Any other spreadsheet

A CSV from anywhere else is read by the same loose headings as InVintory (plus `Domaine` or `Estate` for the producer and `Cuvee` for the wine). It needs a producer, a wine name and a vintage column.

## Rows that are left out

A row is left out, and listed with its reason, when it has no producer, no name, a vintage that is not a year (or is before 1800 or after next year), a quantity that is not a whole number, or no bottles. Add those by hand or fix the file and choose it again.
