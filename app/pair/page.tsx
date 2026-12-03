import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { getAccountFromHeaders } from "@/lib/auth";
import { formatPairingCode, normalizePairingCode } from "@/lib/auth/tokens";

export const metadata: Metadata = { title: "Pair this device" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const primaryButton =
  "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-burgundy px-5 text-base font-medium text-canvas";

/**
 * Where an unpaired device lands. Enter the one-time code shown on the
 * computer that runs Cloud Wine; that pairs this device to a person in the
 * household. Opening a pairing link fills the code in, but nothing is paired
 * until the button is pressed.
 */
export default async function PairPage({ searchParams }: Props) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const prefilled = normalizePairingCode(one(params.code));
  const failed = one(params.error) !== "";
  const account = getAccountFromHeaders(await headers());

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-6 pt-16 pb-16">
      <h1 className="text-center">
        <Wordmark className="text-5xl" />
      </h1>

      {account ? (
        <p role="status" className="rounded-card border border-mist bg-white p-4 text-base">
          This device is paired as {account.name}.{" "}
          <Link href="/" className="font-medium text-sky underline">
            Open the cellar
          </Link>
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold text-burgundy">
          {account ? "Pair as someone else" : "Pair this device"}
        </h2>
        <p className="text-base text-ink/80">
          Cloud Wine is private to your household. On the computer that runs it, open the household page and
          choose &ldquo;Pair a device&rdquo;, then enter the code here.
        </p>
      </div>

      {failed ? (
        <p role="alert" className="rounded-card border border-mist bg-white p-4 text-base">
          That code did not work. A code works once and lasts ten minutes. Ask for a new one and try again.
        </p>
      ) : null}

      <form method="post" action="/api/pair" className="flex flex-col gap-4">
        <label className="flex flex-col gap-2 text-base font-medium">
          Pairing code
          <input
            name="code"
            required
            defaultValue={prefilled ? formatPairingCode(prefilled) : ""}
            placeholder="ABCD-2345"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={16}
            className="min-h-14 rounded-xl border border-mist bg-white px-4 text-center text-2xl font-medium tracking-widest uppercase placeholder:text-ink/30"
          />
        </label>
        <button type="submit" className={primaryButton}>
          Pair this device
        </button>
      </form>
    </main>
  );
}
