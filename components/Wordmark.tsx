type WordmarkProps = {
  /** Burgundy on Canvas (default) or Canvas on Burgundy. */
  tone?: "burgundy" | "canvas";
  className?: string;
};

/**
 * The "Cloud Wine" wordmark, set in Parisienne. See DESIGN.md: always two
 * words, never smaller than 20px high, and never used for body text.
 */
export function Wordmark({ tone = "burgundy", className = "" }: WordmarkProps) {
  const colour = tone === "burgundy" ? "text-burgundy" : "text-canvas";
  return (
    <span
      data-testid="wordmark"
      className={`font-display leading-none ${colour} ${className}`.trim()}
    >
      Cloud Wine
    </span>
  );
}
