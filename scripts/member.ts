/**
 * Household members, from the terminal on the machine that runs Cloud Wine.
 *
 *   npm run member -- list                 who is in the household, and their paired devices
 *   npm run member -- add "Name"           add a person (only when AI_PROVIDER is stub or openai;
 *                                          with chatgpt, a person joins with `npm run signin`)
 *   npm run member -- pair "Name"          a one-time code to pair a phone to that person
 *   npm run member -- unpair <device id>   unpair a device (ids are shown by `list`)
 *
 * Uses the same DATA_DIR as the app (.env.local is read). The same things can
 * be done at http://127.0.0.1:3000/host/members in a browser on this computer.
 */
import { loadEnvConfig } from "@next/env";
import {
  MemberError,
  addLocalMember,
  createPairingCode,
  findMemberByName,
  listHousehold,
  syncMembersFromSignIns,
  unpairDevice,
} from "@/lib/auth/members";
import { formatPairingCode } from "@/lib/auth/tokens";
import { closeDb, getDb } from "@/lib/db";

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
      console.error(`Nobody in the household is called exactly "${args.join(" ")}". See: npm run member -- list`);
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

  console.error('Usage: npm run member -- list | add "Name" | pair "Name" | unpair <device id>');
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
