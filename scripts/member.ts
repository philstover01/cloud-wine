/**
 * Household members, from the terminal on the machine that runs Cloud Wine.
 *
 *   npm run member -- list                 who is in the household, and their paired devices
 *   npm run member -- add "Name"           add a person (only when AI_PROVIDER is stub or openai;
 *                                          with chatgpt, a person joins with `npm run signin`)
 *   npm run member -- pair "Name"          a one-time code to pair a phone to that person
 *   npm run member -- unpair <device id>   unpair a device (ids are shown by `list`)
 *   npm run member -- remove "Name"        remove a person; add --yes to unpair their devices too
 *   npm run member -- move "From" "To"     move a hand-added person's devices to someone who has
 *                                          signed in with ChatGPT (nothing needs pairing again)
 *
 * Uses the same DATA_DIR as the app (.env.local is read). The same things can
 * be done at http://127.0.0.1:3000/host/members in a browser on this computer.
 */
import { loadEnvConfig } from "@next/env";
import { listAccounts } from "@/lib/ai/chatgpt";
import {
  MemberError,
  addLocalMember,
  createPairingCode,
  findMemberByName,
  listHousehold,
  moveMemberDevices,
  removeMember,
  syncMembersFromSignIns,
  unpairDevice,
} from "@/lib/auth/members";
import { formatPairingCode } from "@/lib/auth/tokens";
import { closeDb, getDb } from "@/lib/db";

const nobodyCalled = (name: string) => `Nobody in the household is called exactly "${name}". See: npm run member -- list`;

function printCode(name: string, code: string): void {
  console.log(`Pairing code for ${name}: ${formatPairingCode(code)}`);
  console.log("Open Cloud Wine on the device and enter it. It works once and lasts ten minutes.");
}

async function main([command, ...args]: string[]): Promise<number> {
  loadEnvConfig(process.cwd(), false, { info: () => undefined, error: console.error });
  const db = getDb();
  await syncMembersFromSignIns(db);

  if (command === "list") {
    const household = listHousehold(db);
    if (household.length === 0) console.log("Nobody is in the household yet.");
    for (const member of household) {
      console.log(member.name);
      for (const device of member.devices) console.log(`  device ${device.id}: ${device.label}, paired ${device.createdAt.slice(0, 10)}`);
    }
    return 0;
  }

  if (command === "add" && args[0]) {
    const member = addLocalMember(db, args.join(" "));
    console.log(`${member.name} is in the household.`);
    printCode(member.name, createPairingCode(db, member.id).code);
    return 0;
  }

  if (command === "pair" && args[0]) {
    const member = findMemberByName(db, args.join(" "));
    if (!member) {
      console.error(nobodyCalled(args.join(" ")));
      return 1;
    }
    printCode(member.name, createPairingCode(db, member.id).code);
    return 0;
  }

  if (command === "unpair" && /^\d+$/.test(args[0] ?? "")) {
    if (!unpairDevice(db, Number(args[0]))) {
      console.error("There is no paired device with that id. See: npm run member -- list");
      return 1;
    }
    console.log("Unpaired. That device will be asked for a pairing code next time.");
    return 0;
  }

  if (command === "remove" && args[0]) {
    const name = args.filter((arg) => arg !== "--yes").join(" ");
    const member = findMemberByName(db, name);
    if (!member) {
      console.error(nobodyCalled(name));
      return 1;
    }
    const removed = removeMember(db, member.id, { confirmed: args.includes("--yes"), accounts: await listAccounts() });
    if (removed.ok) {
      console.log(`${member.name} is no longer in the household.`);
      if (removed.unpaired > 0) console.log("Their devices will be asked for a pairing code next time.");
      return 0;
    }
    if (removed.reason === "has-devices") {
      const count = removed.devices === 1 ? "1 paired device" : `${removed.devices} paired devices`;
      console.error(`${member.name} still has ${count}. To remove them and unpair it all: npm run member -- remove "${member.name}" --yes`);
    } else if (removed.reason === "signed-in") {
      console.error(`${member.name} joined by signing in with ChatGPT and cannot be removed here yet. Sign them out (npm run signin -- --sign-out) and unpair their devices instead.`);
    } else {
      console.error(nobodyCalled(name));
    }
    return 1;
  }

  if (command === "move" && args.length === 2) {
    const [from, to] = args.map((name) => findMemberByName(db, name));
    if (!from || !to) {
      console.error(nobodyCalled(args[from ? 1 : 0]));
      return 1;
    }
    const moved = moveMemberDevices(db, from.id, to.id);
    if (!moved.ok) {
      console.error(
        moved.reason === "not-signed-in"
          ? `${to.name} has not signed in with ChatGPT. Devices move only to a person who has.`
          : "Name two different people.",
      );
      return 1;
    }
    console.log(`${moved.moved === 1 ? "1 device now belongs" : `${moved.moved} devices now belong`} to ${to.name}. Nothing needs pairing again.`);
    console.log(`${from.name} is still in the household. To remove them: npm run member -- remove "${from.name}"`);
    return 0;
  }

  console.error('Usage: npm run member -- list | add "Name" | pair "Name" | unpair <device id> | remove "Name" [--yes] | move "From" "To"');
  return 1;
}

main(process.argv.slice(2))
  .catch((error: unknown) => {
    console.error(error instanceof MemberError ? error.message : error instanceof Error ? error.message : "That did not work.");
    return 1;
  })
  .then((code) => {
    closeDb();
    process.exit(code);
  });
