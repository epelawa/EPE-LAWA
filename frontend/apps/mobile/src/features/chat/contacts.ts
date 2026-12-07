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

export function normalisePhone(raw: string): string | null {
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length === 11) digits = `234${digits.slice(1)}`;
  if (!/^\d{8,15}$/.test(digits)) return null;
  return digits;
}

export function phoneHash(normalised: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, `epelawa-phone:v1:${normalised}`);
}

export type ContactMatch = PersonHit & { contactName: string };

export async function matchContacts(): Promise<{ granted: boolean; matches: ContactMatch[] }> {
  const permission = await Contacts.requestPermissionsAsync();
  if (!permission.granted) return { granted: false, matches: [] };
  const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name], pageSize: 3000 });
  const byHash = new Map<string, string>();
  for (const contact of data) {
    for (const phone of contact.phoneNumbers ?? []) {
      const normal = phone.number ? normalisePhone(phone.number) : null;
      if (normal) byHash.set(await phoneHash(normal), contact.name ?? "Contact");
      if (byHash.size >= 2000) break;
    }
  }
  const hashes = [...byHash.keys()];
  const matches: ContactMatch[] = [];
  for (let i = 0; i < hashes.length; i += 500) {
    const hits = await phoneLookup(hashes.slice(i, i + 500));
    for (const hit of hits) matches.push({ ...hit, contactName: (hit.hash && byHash.get(hit.hash)) || hit.display_name });
  }
  return { granted: true, matches };
}
