/**
 * Download my data (Settings → Account): asks the server for everything it keeps
 * about the member (`member_data_export`, their own rows only, no secrets), adds
 * what this phone keeps (saved stories, reading history, settings), saves it as
 * one JSON file and opens the share sheet so they can keep it anywhere.
 */
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { supabase } from "../../lib/supabase";
import { fromSupabase } from "../../lib/errors";
import { useLibrary } from "../library/store";

export async function exportMyData(): Promise<"shared" | "saved"> {
  const { data, error, status } = await supabase().rpc("member_data_export");
  if (error) throw fromSupabase(error, "member_data_export", status);
  const library = useLibrary.getState();
  const bundle = {
    ...(data as Record<string, unknown>),
    on_this_phone: { saved_stories: library.saved, reading_history: library.recent, text_scale: library.textScale },
  };
  const day = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.document, `epelawa-my-data-${day}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(bundle, null, 2));
  if (await Sharing.isAvailableAsync().catch(() => false)) {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Your EPE LAWA data", UTI: "public.json" });
    return "shared";
  }
  return "saved";
}
