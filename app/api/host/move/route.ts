import { getDb } from "@/lib/db";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";
import { moveMemberDevices } from "@/lib/auth/members";

const id = (value: unknown) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

/**
 * Moves the devices paired to one member (`from`) to a member who has signed
 * in with ChatGPT (`to`). Host-only. The devices stay paired and use the
 * signed-in person's plan from their next request.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/members`;

  let from: number | null = null;
  let to: number | null = null;
  try {
    const form = await request.formData();
    from = id(form.get("from"));
    to = id(form.get("to"));
  } catch {
    // Handled below.
  }
  if (from === null || to === null) return Response.redirect(`${page}?error=failed`, 303);

  const moved = moveMemberDevices(getDb(), from, to);
  if (!moved.ok) return Response.redirect(`${page}?error=failed`, 303);
  return Response.redirect(`${page}?moved=${moved.moved}&to=${moved.to.id}`, 303);
}
