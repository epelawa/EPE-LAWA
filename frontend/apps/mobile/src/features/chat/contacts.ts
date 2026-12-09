/**
 * Find people from your phone contacts without uploading the address book:
 * each number is normalised to +234 form and hashed on the phone
 * (SHA-256 with an app prefix); only hashes are compared, in batches, and the
 * server rate-limits lookups. Members appear only if they turned on
 * "Let people find me by phone number" in Me → Privacy.
 */
import * as Contacts from "expo-contacts";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { phoneLookup, type PersonHit } from "./api";
import { normalisePhone } from "./rules";

export { normalisePhone } from "./rules";

export function phoneHash(normalised: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, `epelawa-phone:v1:${normalised}`);
}

export type ContactMatch = PersonHit & { contactName: string };
/** A contact who isn't findable on EPE LAWA (yet): offered an invite instead. */
export type ContactInvite = { name: string; number: string };

const MAX_NUMBERS = 3000;

/** The prominent disclosure shown before the system contacts permission request. */
export const CONTACTS_DISCLOSURE =
  "EPE LAWA reads the phone numbers in your contacts to show which of them are on EPE LAWA. " +
  "Each number is turned into a scrambled code on your phone and only those codes are sent to EPE LAWA to look for matches. " +
  "Names and numbers never leave your phone, and your contact list is not stored. You can turn contacts access off at any time in your phone's settings.";

export async function contactsPermissionGranted(): Promise<boolean> {
  try {
    return (await Contacts.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function matchContacts(): Promise<{ granted: boolean; matches: ContactMatch[]; invites: ContactInvite[] }> {
  const permission = await Contacts.requestPermissionsAsync();
  if (!permission.granted) return { granted: false, matches: [], invites: [] };
  // Every page of the address book (not just the first), until the cap.
  const byHash = new Map<string, { name: string; number: string }>();
  const seen = new Set<string>();
  let pageOffset = 0;
  for (let page = 0; page < 10 && byHash.size < MAX_NUMBERS; page += 1) {
    const { data, hasNextPage } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name], pageSize: 500, pageOffset });
    for (const contact of data) {
      for (const phone of contact.phoneNumbers ?? []) {
        const normal = normalisePhone(phone.number ?? (phone as { digits?: string }).digits ?? "");
        if (!normal || seen.has(normal)) continue;
        seen.add(normal);
        byHash.set(await phoneHash(normal), { name: contact.name ?? "Contact", number: phone.number ?? `+${normal}` });
        if (byHash.size >= MAX_NUMBERS) break;
      }
      if (byHash.size >= MAX_NUMBERS) break;
    }
    if (!hasNextPage) break;
    pageOffset += data.length;
  }
  const hashes = [...byHash.keys()];
  const matches: ContactMatch[] = [];
  const found = new Set<string>();
  for (let i = 0; i < hashes.length; i += 500) {
    const hits = await phoneLookup(hashes.slice(i, i + 500));
    for (const hit of hits) {
      if (found.has(hit.user_id)) continue;
      found.add(hit.user_id);
      matches.push({ ...hit, contactName: (hit.hash && byHash.get(hit.hash)?.name) || hit.display_name });
      if (hit.hash) byHash.delete(hit.hash);
    }
  }
  const invites = [...byHash.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 300);
  return { granted: true, matches, invites };
}

/** The message for "Invite to EPE LAWA" (no tracking, just the public link). */
export function inviteText(link: string): string {
  return `Join me on EPE LAWA, the voice of Epe Division: news, radio and chats for our community. ${link}`;
}
