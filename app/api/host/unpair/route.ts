import { getDb } from "@/lib/db";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";
import { unpairDevice } from "@/lib/auth/members";

/** Unpairs one device: it is asked for a pairing code again on its next visit. Host-only. */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/members`;

  let deviceId = Number.NaN;
  try {
    deviceId = Number((await request.formData()).get("device"));
  } catch {
    // Handled below.
  }
  if (!Number.isSafeInteger(deviceId) || deviceId <= 0 || !unpairDevice(getDb(), deviceId)) {
    return Response.redirect(`${page}?error=failed`, 303);
  }
  return Response.redirect(`${page}?unpaired=1`, 303);
}
