"use client";

/** Opens the browser's print dialog. Hidden on the printed page. */
export function PrintButton({ children, className }: { children: string; className: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`${className} print:hidden`}>
      {children}
    </button>
  );
}
