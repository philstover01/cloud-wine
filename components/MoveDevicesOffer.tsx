import type { MoveOffer } from "@/lib/auth/members";

const quietButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-mist bg-white px-4 text-base font-medium text-ink";

const devicesOf = (offer: MoveOffer) => {
  const labels = offer.from.devices.map((device) => device.label);
  return labels.length === 1 ? `${labels[0]} is` : `${labels.length} devices (${labels.join(", ")}) are`;
};

/**
 * For the host's pages, after someone has signed in with ChatGPT: a member
 * added by hand looks like the same person and already has devices paired.
 * Offers to move those devices to the signed-in member, so the phones keep
 * working and their requests use that person's plan. Nothing moves until the
 * button is pressed.
 */
export function MoveDevicesOffer({ offer }: { offer: MoveOffer }) {
  const { from, to } = offer;
  return (
    <form
      method="post"
      action="/api/host/move"
      data-move-offer={`${from.id}-${to.id}`}
      className="flex flex-col gap-2 rounded-xl border border-mist bg-canvas p-3"
    >
      <input type="hidden" name="from" value={from.id} />
      <input type="hidden" name="to" value={to.id} />
      <p className="text-sm text-ink">
        {offer.why === "same-name" ? (
          <>
            <span className="font-medium break-all">{from.name}</span> was added by hand and looks like the same person.
          </>
        ) : (
          <>
            This browser is paired as <span className="font-medium break-all">{from.name}</span>, who was added by hand.
          </>
        )}{" "}
        {devicesOf(offer)} paired to {from.name}. Move {from.devices.length === 1 ? "it" : "them"} to{" "}
        <span className="break-all">{to.name}</span>, and label reading and research from{" "}
        {from.devices.length === 1 ? "it" : "them"} will use this ChatGPT plan. Nothing needs pairing again.
      </p>
      <button type="submit" className={`${quietButton} self-start`} aria-label={`Move ${from.name}'s devices to ${to.name}`}>
        Move devices here
      </button>
    </form>
  );
}
