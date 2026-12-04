import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccounts, type AccountSummary } from "@/lib/ai/chatgpt";
import { isLoopbackRequest } from "@/lib/auth/host";
import { MoveDevicesOffer } from "@/components/MoveDevicesOffer";
import { getAccountFromHeaders } from "@/lib/auth";
import { listHousehold, moveOffers, syncMembersFromSignIns, type HouseholdMember } from "@/lib/auth/members";
import { formatPairingCode, normalizePairingCode } from "@/lib/auth/tokens";
import { getDb } from "@/lib/db";
import { PageHeading } from "@/components/PageHeading";

export const metadata: Metadata = { title: "Household" };
export const dynamic = "force-dynamic";

const quietButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-mist bg-white px-4 text-base font-medium text-ink";
const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-burgundy px-5 text-base font-medium text-canvas";

const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
};

function planLine(member: HouseholdMember, accounts: AccountSummary[], provider: string): string | null {
  const account = accounts.find((a) => a.id === member.accountId);
  if (provider !== "chatgpt") return account ? null : "Added on this computer.";
  if (!account) return "Not signed in with ChatGPT, so label reading and research are off for this person.";
  if (!account.signedIn) return "Signed out of ChatGPT. Label reading and research are off until they sign in again.";
  if (!account.planUsage) return "Signed in, but plan usage was not allowed, so label reading and research are off.";
  return "Label reading and research use this person's own ChatGPT plan.";
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Host-only page: who is in the household, which devices are paired to
 * them, a pairing code for a new device, and unpairing. Anyone not on the
 * machine that runs Cloud Wine gets "not found".
 */
export default async function HostMembersPage({ searchParams }: Props) {
  const requestHeaders = await headers();
  if (!isLoopbackRequest(requestHeaders)) notFound();

  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

  const db = getDb();
  const accounts = await listAccounts();
  // A completed sign-in is what makes someone a member.
  await syncMembersFromSignIns(db, { accounts });
  const household = listHousehold(db);
  const provider = (process.env.AI_PROVIDER ?? "").trim().toLowerCase() || "stub";

  const code = normalizePairingCode(one(params.code));
  const codeFor = code ? household.find((member) => String(member.id) === one(params.member)) : undefined;
  const problem = one(params.error);
  const unpaired = one(params.unpaired) !== "";

  // Asked to remove someone who still has paired devices: ask before unpairing them.
  const removing = household.find((member) => member.devices.length > 0 && String(member.id) === one(params.remove));
  const removed = /^\d+$/.test(one(params.removed)) ? Number(one(params.removed)) : null;
  const moved = /^\d+$/.test(one(params.moved)) ? Number(one(params.moved)) : null;
  const movedTo = household.find((member) => String(member.id) === one(params.to));
  // A saved sign-in is what makes someone a member, so they cannot be removed while it is here.
  const savedSignIn = (member: HouseholdMember) => accounts.some((account) => account.id === member.accountId);
  // Devices of a member added by hand that could move to someone who has signed in.
  const offers = moveOffers(db, { usedHere: getAccountFromHeaders(requestHeaders, { db })?.memberId ?? null });

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-12 pb-16">
      <header className="flex flex-col gap-2">
        <PageHeading>Household</PageHeading>
        <p className="text-base text-ink/80">
          Everyone here shares one cellar. A phone gets in by pairing with one person: make a code here, then
          enter it on the phone. This page only opens on this computer.
        </p>
      </header>

      {code && codeFor ? (
        <section role="status" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4">
          <h2 className="text-base font-medium">Pairing code for {codeFor.name}</h2>
          <p className="text-center text-3xl font-semibold tracking-widest text-burgundy">{formatPairingCode(code)}</p>
          <p className="text-sm text-ink/80">
            Open Cloud Wine on the device and enter this code. It works once and lasts ten minutes.
          </p>
        </section>
      ) : null}
      {unpaired ? (
        <p role="status" className="rounded-card border border-mist bg-white p-4 text-base">
          Unpaired. That device will be asked for a pairing code next time.
        </p>
      ) : null}
      {removed !== null ? (
        <p role="status" className="rounded-card border border-mist bg-white p-4 text-base">
          Removed from the household.
          {removed > 0
            ? ` ${removed === 1 ? "Their device" : `Their ${removed} devices`} will be asked for a pairing code next time.`
            : ""}
        </p>
      ) : null}
      {moved !== null && movedTo ? (
        <p role="status" className="rounded-card border border-mist bg-white p-4 text-base">
          {moved === 1 ? "1 device now belongs" : `${moved} devices now belong`} to{" "}
          <span className="break-all">{movedTo.name}</span>. Nothing needs pairing again.
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-card border border-mist bg-white p-4 text-base">
          {problem === "signed_in"
            ? "A person who joined by signing in with ChatGPT cannot be removed here yet. Sign them out and unpair their devices instead."
            : "That did not work. Try again."}
        </p>
      ) : null}
      {removing ? (
        <section role="alert" className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4">
          <h2 className="text-base font-medium break-all">Remove {removing.name}?</h2>
          <p className="text-sm text-ink/80">
            {removing.devices.length === 1
              ? `Their ${removing.devices[0].label} is still paired. It will be unpaired and asked for a pairing code next time.`
              : `Their ${removing.devices.length} devices are still paired. They will be unpaired and asked for a pairing code next time.`}{" "}
            The cellar is not changed.
          </p>
          <div className="flex flex-wrap gap-2">
            <form method="post" action="/api/host/remove">
              <input type="hidden" name="member" value={removing.id} />
              <input type="hidden" name="confirm" value="yes" />
              <button type="submit" className={primaryButton}>
                Remove and unpair
              </button>
            </form>
            <Link href="/host/members" className={quietButton}>
              Keep
            </Link>
          </div>
        </section>
      ) : null}

      {household.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {household.map((member) => {
            const plan = planLine(member, accounts, provider);
            return (
              <li key={member.id} className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4">
                <div className="flex flex-col gap-1">
                  <h2 className="text-base font-medium break-all">{member.name}</h2>
                  {plan ? <p className="text-sm text-ink/80">{plan}</p> : null}
                </div>

                {member.devices.length > 0 ? (
                  <ul className="flex flex-col divide-y divide-mist border-y border-mist">
                    {member.devices.map((device) => (
                      <li key={device.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="flex flex-col">
                          <span className="text-base">{device.label}</span>
                          <span className="text-sm text-ink/80">
                            Paired {day(device.createdAt)} · last used {day(device.lastSeenAt)}
                          </span>
                        </div>
                        <form method="post" action="/api/host/unpair">
                          <input type="hidden" name="device" value={device.id} />
                          <button type="submit" className={quietButton} aria-label={`Unpair ${device.label} from ${member.name}`}>
                            Unpair
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink/80">No devices paired yet.</p>
                )}

                {offers
                  .filter((offer) => offer.to.id === member.id)
                  .map((offer) => (
                    <MoveDevicesOffer key={offer.from.id} offer={offer} />
                  ))}

                <div className="flex flex-wrap gap-2">
                  <form method="post" action="/api/host/pair">
                    <input type="hidden" name="member" value={member.id} />
                    <button type="submit" className={primaryButton} aria-label={`Pair a device for ${member.name}`}>
                      Pair a device
                    </button>
                  </form>
                  {savedSignIn(member) ? null : (
                    <form method="post" action="/api/host/remove">
                      <input type="hidden" name="member" value={member.id} />
                      <button type="submit" className={quietButton} aria-label={`Remove ${member.name} from the household`}>
                        Remove
                      </button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card border border-mist bg-white p-4 text-base">
          Nobody is in the household yet.{" "}
          {provider === "chatgpt" ? (
            <>A person joins by signing in with ChatGPT on this computer.</>
          ) : (
            <>
              Add someone from the Cloud Wine folder on this computer: <code>npm run member -- add &quot;Name&quot;</code>
            </>
          )}
        </p>
      )}

      <p className="text-sm text-ink/80">
        <Link href="/host/signin" className="font-medium text-sky underline">
          Sign in with ChatGPT
        </Link>{" "}
        adds a person and lets their requests use their own ChatGPT plan.
        {provider !== "chatgpt" ? (
          <>
            {" "}
            With <code>AI_PROVIDER={provider}</code> no sign-in is needed: add people with{" "}
            <code>npm run member -- add &quot;Name&quot;</code>.
          </>
        ) : null}
      </p>
    </main>
  );
}
