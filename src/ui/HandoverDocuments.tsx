// Supporting documents of a handover (delivery note, damage photos, signed
// papers): camera, gallery (several) or PDF. Saved locally first and uploaded
// by the pending-files queue to the private documents bucket, so it works offline.
import { useQuery } from '@powersync/react';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import { useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { useAuth } from '@/lib/auth';
import { compressPhoto, downloadToLocal, localUri, processUploads, saveFile, saveImage } from '@/lib/files';
import { newId, nowIso } from '@/lib/ids';
import { Body, Button, Label, Row } from '@/ui/components';
import { takePhoto } from '@/ui/PhotoStrip';
import { colors, space } from '@/ui/theme';

type DocRow = { id: string; storage_path: string; content_type: string; file_name: string | null; uploaded_at: string };

export function HandoverDocuments({ assignmentId, handoverId, editable }: { assignmentId: string; handoverId: string; editable: boolean }) {
  const { userId } = useAuth();
  const { data: docs } = useQuery<DocRow>(
    `SELECT id, storage_path, content_type, file_name, uploaded_at FROM handover_documents
     WHERE handover_id = ? AND deleted_at IS NULL ORDER BY uploaded_at`, [handoverId]);
  const { data: pending } = useQuery<{ path: string; last_error: string | null }>('SELECT path, last_error FROM pending_files');
  const [busy, setBusy] = useState<string | null>(null);

  const add = async (source: 'camera' | 'gallery' | 'pdf') => {
    setBusy(source);
    try {
      const files: { uri: string; type: 'image/jpeg' | 'application/pdf'; name: string | null }[] = [];
      if (source === 'camera') {
        const uri = await takePhoto();
        if (uri) files.push({ uri, type: 'image/jpeg', name: null });
      } else if (source === 'gallery') {
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 });
        if (!r.canceled) for (const a of r.assets) files.push({ uri: await compressPhoto(a.uri), type: 'image/jpeg', name: a.fileName ?? null });
      } else {
        const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: false, copyToCacheDirectory: true });
        if (!r.canceled) files.push({ uri: r.assets[0].uri, type: 'application/pdf', name: r.assets[0].name ?? null });
      }
      for (const f of files) {
        const docId = newId();
        const path = `${assignmentId}/handovers/${handoverId}/${docId}.${f.type === 'application/pdf' ? 'pdf' : 'jpg'}`;
        if (f.type === 'application/pdf') await saveFile('documents', path, f.uri, f.type);
        else await saveImage('documents', path, f.uri);
        await db.execute(
          `INSERT INTO handover_documents (id, assignment_id, handover_id, storage_path, content_type, file_name, uploaded_by, uploaded_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [docId, assignmentId, handoverId, path, f.type, f.name, userId, nowIso(), nowIso()],
        );
      }
    } catch (e) {
      Alert.alert('Document not saved', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const failed = docs.some((d) => pending.find((p) => p.path === d.storage_path)?.last_error);

  return (
    <View style={{ gap: space.sm }}>
      <Label>Documents {docs.length ? `(${docs.length})` : ''}</Label>
      {docs.length ? (
        <ScrollView horizontal contentContainerStyle={{ gap: space.sm }}>
          {docs.map((d) => <DocThumb key={d.id} doc={d} pending={pending} />)}
        </ScrollView>
      ) : <Body muted>No documents yet (delivery note, photos, signed papers).</Body>}
      {editable ? (
        <Row>
          <Button title="📷 Camera" variant="secondary" busy={busy === 'camera'} onPress={() => void add('camera')} />
          <Button title="🖼 Gallery" variant="secondary" busy={busy === 'gallery'} onPress={() => void add('gallery')} />
          <Button title="📄 PDF" variant="secondary" busy={busy === 'pdf'} onPress={() => void add('pdf')} />
        </Row>
      ) : null}
      {failed ? <Button title="Retry uploads now" variant="secondary" onPress={() => void processUploads()} /> : null}
    </View>
  );
}

function DocThumb({ doc, pending }: { doc: DocRow; pending: { path: string; last_error: string | null }[] }) {
  const p = pending.find((x) => x.path === doc.storage_path);
  const state = !p ? 'Uploaded' : p.last_error ? 'Upload failed' : 'Waiting';
  const uri = localUri(doc.storage_path);
  const open = async () => {
    try {
      const local = uri ?? await downloadToLocal('documents', doc.storage_path);
      if (doc.content_type === 'application/pdf') await Print.printAsync({ uri: local });
    } catch {
      Alert.alert('Cannot open', 'This document is on the server; open it when online.');
    }
  };
  return (
    <Pressable onPress={() => void open()} style={{ width: 96, gap: 2 }}>
      {doc.content_type !== 'application/pdf' && uri
        ? <Image source={{ uri }} style={{ width: 96, height: 120, backgroundColor: colors.border }} />
        : <View style={{ width: 96, height: 120, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border }}>
            <Text>{doc.content_type === 'application/pdf' ? '📄 PDF' : '🖼 Photo'}</Text>
          </View>}
      <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>{doc.file_name ?? new Date(doc.uploaded_at).toLocaleDateString()}</Text>
      <Text style={{ fontSize: 11, color: state === 'Uploaded' ? colors.present : state === 'Upload failed' ? colors.missing : colors.muted }}>{state}</Text>
    </Pressable>
  );
}
