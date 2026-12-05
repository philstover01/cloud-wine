import Link from "next/link";
import { PageHeading } from "@/components/PageHeading";
import { PrintButton } from "@/components/PrintButton";
import { cabinetLayout } from "@/lib/cabinet/places";
import { getDb } from "@/lib/db";

export const metadata = { title: "Row markers" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

const PRIMARY =
  "flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90";

/**
 * Small row-number labels to print, cut out and stick on a rack post: one per
 * row of each rack, sized to fit a post. Marking every row, or every fifth,
 * is a help; the app works without them.
 */
export default function RowMarkersPage() {
  const sections = cabinetLayout(getDb()).flatMap((cabinet, _, all) =>
    cabinet.sections.map((section) => ({ ...section, title: all.length > 1 ? `${cabinet.name} · ${section.name}` : section.name })),
  );

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-6 pb-10 print:max-w-none print:p-0">
      <div className="flex flex-col gap-2 print:hidden">
        <PageHeading>Row markers</PageHeading>
        <p className="text-sm text-ink/80">
          Print this page, cut out the labels and stick one beside each row, or every fifth. Rows count from the top. The app
          works without them.
        </p>
      </div>
      {sections.length === 0 ? (
        <p className="text-base text-ink/80">
          Set up the cabinet first.{" "}
          <Link href="/cabinet/setup" className="text-sky underline underline-offset-2">
            Set up the cabinet
          </Link>
        </p>
      ) : (
        <>
          <PrintButton className={PRIMARY}>Print the markers</PrintButton>
          {sections.map((section) => (
            <section key={section.id} aria-label={section.title} className="flex break-inside-avoid flex-col gap-1">
              <h2 className="text-sm font-semibold text-ink">{section.title}</h2>
              <ol className="flex flex-wrap gap-1">
                {section.rows.map((row) => (
                  // About 18 by 14 mm: narrow enough for a rack post, the number large enough to read from standing height.
                  <li
                    key={row.id}
                    className="flex h-[14mm] w-[18mm] flex-col items-center justify-center border border-dashed border-ink/50 bg-white text-ink"
                  >
                    <span className="text-xl leading-none font-semibold tabular-nums">{row.number}</span>
                    <span className="max-w-full truncate px-0.5 text-[7px] leading-tight">{section.name}</span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
