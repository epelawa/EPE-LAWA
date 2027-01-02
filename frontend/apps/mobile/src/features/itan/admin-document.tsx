import { useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { siteLink } from '../../lib/config';
import { supabase } from '../../lib/supabase';
import { deadline } from '../../lib/http';
import { Button } from '../../components/ui/button';
import { AppText } from '../../components/ui/text';
import type { ItanDocument } from './documents';

export type ItanPdfSelection = { file: File; name: string };

export async function pickItanPdf(): Promise<ItanPdfSelection | null> {
 const pick = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
 if (pick.canceled) return null;
 const asset = pick.assets[0];
 if (!asset) throw new Error('Choose a PDF.');
 const file = new File(asset.uri);
 if (file.size > 2097152) throw new Error('Choose a PDF up to 2 MB.');
 return { file, name: asset.name || 'document.pdf' };
}

export async function saveItanPdf({ storyId, expected, title, selection, remove = false }: {
 storyId: string; expected: string | null; title: string; selection: ItanPdfSelection | null; remove?: boolean;
}) {
 const form = new FormData();
 form.set('story_id', storyId);
 form.set('expected', expected ?? '');
 if (remove) {
  form.set('remove', 'yes');
  form.set('confirm', 'yes');
 } else {
  if (!selection) throw new Error('Choose a PDF first.');
  form.set('pdf', selection.file, selection.name);
  form.set('title', title);
  form.set('description', '');
  form.set('language', '');
  form.set('author_source', '');
  form.set('rights_note', '');
 }
 const session = await supabase().auth.getSession();
 if (!session.data.session) throw new Error('Sign in again.');
 const timer = deadline(60000);
 try {
  const response = await fetch(siteLink('/api/mobile/admin/itan-pdf'), {
   method: 'POST',
   headers: { Authorization: `Bearer ${session.data.session.access_token}`, 'x-epelawa-app': 'mobile' },
   body: form,
   signal: timer.signal,
   credentials: 'omit',
  });
  const result = await response.json() as { ok: boolean; message?: string };
  if (!response.ok || !result.ok) throw new Error(result.message ?? 'Document could not be confirmed saved. Refresh before retrying.');
 } finally {
  timer.clear();
 }
}

export function ItanAdminDocument({ current, selected, onSelect, onRemove, busy, message }: {
 current: ItanDocument | null;
 selected: ItanPdfSelection | null;
 onSelect: (selection: ItanPdfSelection | null) => void;
 onRemove: () => void;
 busy: boolean;
 message?: string;
}) {
 const [picking, setPicking] = useState(false);
 const [pickerError, setPickerError] = useState('');
 const choose = async () => {
  setPicking(true);
  setPickerError('');
  try {
   const picked = await pickItanPdf();
   if (picked) onSelect(picked);
  } catch (error) {
   setPickerError(error instanceof Error ? error.message : 'PDF could not be selected.');
  } finally {
   setPicking(false);
  }
 };
 return <>
  <AppText variant="subtitle">PDF document</AppText>
  <AppText variant="caption">{selected ? `Selected: ${selected.name}` : current ? `Attached: ${current.title}` : 'No PDF attached.'} Maximum 2 MB, 500 pages. Choose a PDF from your device; it uploads when you save.</AppText>
  <Button label={picking ? 'Choosing…' : selected ? 'Choose a different PDF' : current ? 'Replace PDF' : 'Choose PDF from device'} variant="secondary" disabled={busy || picking} loading={picking} onPress={() => void choose()} />
  {current && !selected ? <Button label="Remove PDF attachment" variant="ghost" disabled={busy} onPress={onRemove} /> : null}
  {pickerError || message ? <AppText variant="caption" accessibilityLiveRegion="polite">{pickerError || message}</AppText> : null}
 </>;
}
