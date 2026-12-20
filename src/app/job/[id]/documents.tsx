// Receiving slips for one job: generate (PDF), preview, share, confirm
// sharing, and add the signed/stamped copy. Works offline: PDFs and photos go
// through the pending-files queue; rows sync through PowerSync.
// Sharing a slip does not prove delivery: delivery comes from handovers.
import { useQuery } from '@powersync/react';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, Image, ScrollView, Text, View } from 'react-native';

import { branchLabel, isTitanStore } from '@/maps/assignedStore';
import { newSessionToken, placeDetails } from '@/maps/provider';
import { db } from '@/db/powersync';
import { useJob } from '@/db/queries';
import { useAuth } from '@/lib/auth';
import { compressPhoto, downloadToLocal, localUri, processUploads, saveFile, saveImage } from '@/lib/files';
import { newId, nowIso } from '@/lib/ids';
import {
  assignSlipNumbers, buildSlips, hasStoreLabel, renderSlipHtml, slipFontSize,
  type Delivery, type Slip, type SlipItem, type SlipLocation, type SlipUnit,
} from '@/slips/build';
import { Banner, Body, Button, Card, Field, Label, Row, Screen, styles } from '@/ui/components';
import { Glyph, kit } from '@/ui/FieldKit';
import { documentStatusLabel } from '@/ui/labels';
import { takePhoto } from '@/ui/PhotoStrip';
import { colors, space } from '@/ui/theme';

type UnitQ = {
  id: string; chair_unit_id: string; slip_no: number | null; titan_ref_id: string; unit_type: string;
  brand: string; brand_other: string | null; model: string | null;
  origin_location_id: string; destination_location_id: string; dismantled_at: string | null; installed_at: string | null;
};
type ItemQ = {
  id: string; equipment_id: string; slip_no: number | null; name: string; variant: string | null; label: string | null;
  category: 'optical_item' | 'lab_fitting'; sort_order: number; origin_location_id: string | null;
  destination_location_id: string; dismantled_at: string | null; installed_at: string | null; condition: string | null;
};
type DeliveryQ = { line_type: string; chair_unit_id: string | null; equipment_id: string | null; from_location_id: string; to_location_id: string; handed_over_at: string; handover_id: string };
type DocQ = { id: string; kind: string; location_id: string; pdf_path: string; status: string; generated_at: string; shared_at: string | null; notes: string | null };
type CopyQ = { id: string; document_id: string; storage_path: string; content_type: string; page_no: number };
type PendingQ = { path: string; attempts: number; last_error: string | null };

const variantLabel = (v: string | null) => (v ? ` (${v === 'led' ? 'LED' : v === 'projector' ? 'Projector' : v})` : '');

export default function Documents() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { job } = useJob(id);
  const { data: jobExtra } = useQuery<{ started_at: string | null; store_location_id: string; engineer_name: string | null }>(
    `SELECT a.started_at, a.store_location_id, p.full_name AS engineer_name
     FROM assignments a LEFT JOIN profiles p ON p.id = a.service_engineer_id WHERE a.id = ?`, [id]);
  const { data: locations } = useQuery<SlipLocation>(
    'SELECT id, type, name, store_code, address, city, place_id FROM locations');
  const { data: units } = useQuery<UnitQ>(
    `SELECT acu.id, acu.chair_unit_id, acu.slip_no, cu.titan_ref_id, cu.unit_type, cu.brand, cu.brand_other, cu.model,
            acu.origin_location_id, acu.destination_location_id, acu.dismantled_at, acu.installed_at
     FROM assignment_chair_units acu JOIN chair_units cu ON cu.id = acu.chair_unit_id
     WHERE acu.assignment_id = ? AND acu.deleted_at IS NULL ORDER BY cu.titan_ref_id`, [id]);
  const { data: items } = useQuery<ItemQ>(
    `SELECT ai.id, ai.equipment_id, ai.slip_no, ec.name, e.variant, e.label, ec.category, ec.sort_order,
            ai.origin_location_id, ai.destination_location_id, ai.dismantled_at, ai.installed_at, ai.condition
     FROM assignment_items ai JOIN equipment e ON e.id = ai.equipment_id JOIN equipment_catalog ec ON ec.id = e.catalog_id
     WHERE ai.assignment_id = ? AND ai.deleted_at IS NULL`, [id]);
  const { data: deliveries } = useQuery<DeliveryQ>(
    `SELECT hl.line_type, hl.chair_unit_id, hl.equipment_id, h.from_location_id, h.to_location_id, h.handed_over_at, h.id AS handover_id
     FROM handover_lines hl JOIN handovers h ON h.id = hl.handover_id
     WHERE h.assignment_id = ? AND h.deleted_at IS NULL AND hl.deleted_at IS NULL
       AND hl.line_type IN ('chair_unit', 'equipment')`, [id]);
  const { data: docs } = useQuery<DocQ>(
    `SELECT id, kind, location_id, pdf_path, status, generated_at, shared_at, notes FROM service_documents
     WHERE assignment_id = ? AND deleted_at IS NULL ORDER BY generated_at DESC`, [id]);
  const { data: copies } = useQuery<CopyQ>(
    `SELECT sc.id, sc.document_id, sc.storage_path, sc.content_type, sc.page_no FROM signed_copies sc
     JOIN service_documents d ON d.id = sc.document_id
     WHERE d.assignment_id = ? AND sc.deleted_at IS NULL ORDER BY sc.page_no`, [id]);
  const { data: pending } = useQuery<PendingQ>('SELECT path, attempts, last_error FROM pending_files');
  const { data: stopRows } = useQuery<{ location_id: string; seq: number }>(
    'SELECT location_id, seq FROM assignment_stops WHERE assignment_id = ? AND deleted_at IS NULL ORDER BY seq', [id]);

  if (!job || !jobExtra[0]) return <Screen><Body muted>Loading…</Body></Screen>;
  const storeId = jobExtra[0].store_location_id;
  const canDocument = job.status === 'in_progress' || job.status === 'completed';

  // ---- Slip input from the local database ----
  const slipUnits: SlipUnit[] = units.map((u) => ({
    rowId: u.id, chairUnitId: u.chair_unit_id, slipNo: u.slip_no,
    description: `Chair Unit — ${u.unit_type === 'doctor' ? 'Doctor' : 'Optical'}, ${u.brand_other ?? u.brand}${u.model ? ` ${u.model}` : ''} (${u.titan_ref_id})`,
    originId: u.origin_location_id, destinationId: u.destination_location_id,
    dismantledAt: u.dismantled_at, installedAt: u.installed_at,
  }));
  const slipItems: SlipItem[] = items.map((i) => ({
    rowId: i.id, equipmentId: i.equipment_id, slipNo: i.slip_no,
    description: `${i.name}${variantLabel(i.variant)}${i.label ? ` — ${i.label}` : ''}`,
    category: i.category, sortOrder: i.sort_order,
    originId: i.origin_location_id ?? storeId, destinationId: i.destination_location_id,
    dismantledAt: i.dismantled_at, installedAt: i.installed_at, condition: i.condition,
  }));
  // Provisional numbers for rows without one; saved when a slip is generated.
  const provisional = assignSlipNumbers(slipUnits, slipItems);
  const withNo = <T extends { rowId: string; slipNo: number | null }>(r: T): T => ({ ...r, slipNo: r.slipNo ?? provisional.get(r.rowId) ?? null });
  const slipDeliveries: Delivery[] = deliveries.map((d) => ({
    assetType: d.line_type === 'chair_unit' ? 'chair_unit' : 'equipment',
    assetId: (d.line_type === 'chair_unit' ? d.chair_unit_id : d.equipment_id)!,
    fromLocationId: d.from_location_id, toLocationId: d.to_location_id, at: d.handed_over_at, handoverId: d.handover_id,
  }));
  const input = {
    assignmentDate: job.scheduled_date ?? jobExtra[0].started_at ?? nowIso(),
    assignedStoreId: storeId,
    locations: Object.fromEntries(locations.map((l) => [l.id, l])),
    units: slipUnits.map(withNo), items: slipItems.map(withNo), deliveries: slipDeliveries,
    stopNo: stopRows.length ? Object.fromEntries(stopRows.map((r) => [r.location_id, r.seq])) : undefined,
  };
  const { slips } = buildSlips(input);

  const prepareSlip = async (slip: Slip) => {
    // Older Google stops may have only the provider's full title. Never overwrite the assigned store.
    const places = { ...input.locations };
    const ids = new Set<string>();
    for (const row of [...input.units, ...input.items]) {
      if (row.slipNo != null && slip.slipNos.includes(row.slipNo)) {
        ids.add(row.originId);
        ids.add(row.destinationId);
      }
    }
    await Promise.all([...ids].map(async key => {
      const loc = places[key];
      if (key === storeId || !loc?.place_id || !isTitanStore(loc.name) || hasStoreLabel(loc.name)) return;
      try {
        const detail = await placeDetails(loc.place_id, newSessionToken(), true);
        const name = detail.placeId === loc.place_id && branchLabel(detail);
        if (name) places[key] = { ...loc, name };
      } catch {
        // Offline: retain the recorded location instead of guessing an area or PIN.
      }
    }));
    await db.writeTransaction(async (tx) => {
      for (const [rowId, no] of provisional) {
        const table = units.some((u) => u.id === rowId) ? 'assignment_chair_units' : 'assignment_items';
        await tx.execute(`UPDATE ${table} SET slip_no = ? WHERE id = ? AND slip_no IS NULL`, [no, rowId]);
      }
    });
    return buildSlips({ ...input, locations: places }).slips.find(s => s.key === slip.key) ?? slip;
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Receiving slips' }} />
      {slips.length === 0 ? <Card><Body muted>Nothing to put on a slip yet.</Body></Card> : null}
      {slips.map((slip) => (
        <SlipCard
          key={slip.key} slip={slip} assignmentId={id} canDocument={canDocument}
          docs={docs.filter((d) => `${d.kind}:${d.location_id}` === slip.key)}
          copies={copies} pending={pending} beforeGenerate={prepareSlip} engineer={jobExtra[0].engineer_name}
        />
      ))}
    </Screen>
  );
}

function uploadState(path: string, pending: PendingQ[]): { text: string; tone: 'ok' | 'warn' | 'error' } {
  const p = pending.find((x) => x.path === path);
  if (!p) return { text: 'Uploaded', tone: 'ok' };
  if (p.last_error) return { text: `Upload failed (${p.attempts}×): ${p.last_error} — retrying automatically`, tone: 'error' };
  return { text: 'Waiting to upload', tone: 'warn' };
}

function SlipCard({ slip, assignmentId, canDocument, docs, copies, pending, beforeGenerate, engineer }: {
  slip: Slip; assignmentId: string; canDocument: boolean; docs: DocQ[]; copies: CopyQ[]; pending: PendingQ[];
  beforeGenerate: (slip: Slip) => Promise<Slip>; engineer: string | null;
}) {
  const { userId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const [notes, setNotes] = useState('');
  const [latest, ...older] = docs;
  const empty = slip.slipNos.length === 0;
  const [heading, ...location] = slip.title.split(' — ');

  const generate = async () => {
    setBusy(true);
    try {
      const prepared = await beforeGenerate(slip);
      let pt = slipFontSize(prepared, notes, engineer);
      const print = (size: number) => Print.printToFileAsync({
        html: renderSlipHtml(prepared, notes, engineer, size), width: 595, height: 842,
      });
      let pdf = await print(pt);
      while (pdf.numberOfPages > 1 && pt > 8) {
        pt = Math.max(8, pt - 1.5);
        const smaller = await print(pt);
        const previous = new File(pdf.uri);
        if (previous.exists && smaller.uri !== pdf.uri) previous.delete();
        pdf = smaller;
      }
      const { uri } = pdf;
      const docId = newId();
      const path = await saveFile('documents', `${assignmentId}/${docId}/${slip.kind}-slip.pdf`, uri, 'application/pdf');
      const now = nowIso();
      await db.execute(
        `INSERT INTO service_documents (id, assignment_id, kind, location_id, handover_id, pdf_path, status, notes, generated_by, generated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'generated', ?, ?, ?, ?)`,
        [docId, assignmentId, slip.kind, slip.locationId, slip.handoverId, path, notes.trim() || null, userId, now, now],
      );
      setNotes('');
    } catch (e) {
      Alert.alert('Slip not generated', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <View style={kit.inline}>
        <View style={kit.iconBox}><Glyph name="document" size={22} /></View>
        <View style={{ flex: 1 }}>
          <Label>{heading}</Label>
          <Text style={styles.navTitle}>{location.join(' — ')}</Text>
        </View>
      </View>
      {slip.warnings.map((w) => <Banner key={w} tone="warn">{w}</Banner>)}
      {!empty ? <Body muted>S. No. {slip.slipNos.join(', ')}</Body> : null}
      {latest ? (
        <DocumentView doc={latest} copies={copies.filter((c) => c.document_id === latest.id)} pending={pending}
          assignmentId={assignmentId} canDocument={canDocument} />
      ) : null}
      {canDocument && !empty ? (
        <Field label="Notes to print (optional)" value={notes} onChangeText={setNotes} multiline />
      ) : null}
      {latest && canDocument && !empty ? <Body muted>Previous versions are kept.</Body> : null}
      {canDocument && !empty ? (
        <Button title={latest ? 'Generate new version' : 'Generate PDF'}
          variant={latest ? 'secondary' : 'primary'} busy={busy} onPress={() => void generate()} />
      ) : null}
      {older.length ? (
        <>
          <Button title={showOlder ? 'Hide older versions' : `Older versions (${older.length})`} variant="secondary" onPress={() => setShowOlder((v) => !v)} />
          {showOlder ? older.map((d) => (
            <DocumentView key={d.id} doc={d} copies={copies.filter((c) => c.document_id === d.id)} pending={pending}
              assignmentId={assignmentId} canDocument={canDocument} />
          )) : null}
        </>
      ) : null}
    </Card>
  );
}

async function openLocal(path: string): Promise<string | null> {
  try {
    return localUri(path) ?? (await downloadToLocal('documents', path));
  } catch (e) {
    Alert.alert('File not on this phone', `It downloads when there is a signal. (${e instanceof Error ? e.message : String(e)})`);
    return null;
  }
}

function DocumentView({ doc, copies, pending, assignmentId, canDocument }: {
  doc: DocQ; copies: CopyQ[]; pending: PendingQ[]; assignmentId: string; canDocument: boolean;
}) {
  const { userId } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const original = uploadState(doc.pdf_path, pending);
  const status = copies.length && (doc.status === 'generated' || doc.status === 'shared') ? 'signed_copy_uploaded' : doc.status;

  const preview = async () => {
    const uri = await openLocal(doc.pdf_path);
    if (uri) await Print.printAsync({ uri });
  };
  const share = async () => {
    const uri = await openLocal(doc.pdf_path);
    if (!uri) return;
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Sharing is not available on this phone');
      return;
    }
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Share receiving slip' });
  };
  const confirmShared = () =>
    Alert.alert('Did you send this slip?', 'Only confirm once you have actually sent it. This does not record delivery.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes, I shared it', onPress: () => void db.execute(
        `UPDATE service_documents SET status = 'shared', shared_by = ?, shared_at = ? WHERE id = ? AND status = 'generated'`,
        [userId, nowIso(), doc.id]) },
    ]);

  const addCopies = async (source: 'camera' | 'gallery' | 'pdf') => {
    setBusy(source);
    try {
      const files: { uri: string; type: 'image/jpeg' | 'application/pdf' }[] = [];
      if (source === 'camera') {
        const uri = await takePhoto();
        if (uri) files.push({ uri, type: 'image/jpeg' });
      } else if (source === 'gallery') {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 });
        if (!result.canceled) for (const a of result.assets) files.push({ uri: await compressPhoto(a.uri), type: 'image/jpeg' });
      } else {
        const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: false, copyToCacheDirectory: true });
        if (!result.canceled) files.push({ uri: result.assets[0].uri, type: 'application/pdf' });
      }
      let page = copies.reduce((m, c) => Math.max(m, c.page_no), 0);
      for (const f of files) {
        const copyId = newId();
        const path = `${assignmentId}/${doc.id}/signed-${copyId}.${f.type === 'application/pdf' ? 'pdf' : 'jpg'}`;
        if (f.type === 'application/pdf') await saveFile('documents', path, f.uri, f.type);
        else await saveImage('documents', path, f.uri);
        await db.execute(
          `INSERT INTO signed_copies (id, document_id, storage_path, content_type, page_no, uploaded_by, uploaded_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [copyId, doc.id, path, f.type, ++page, userId, nowIso(), nowIso()],
        );
      }
    } catch (e) {
      Alert.alert('Signed copy not saved', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const failed = original.tone === 'error' || copies.some((c) => uploadState(c.storage_path, pending).tone === 'error');

  return (
    <View style={{ gap: space.sm, borderTopWidth: 1, borderColor: colors.border, paddingTop: space.sm }}>
      <Text style={styles.navTitle}>Generated {new Date(doc.generated_at).toLocaleString()}</Text>
      {doc.notes ? <Body muted>Notes: {doc.notes}</Body> : null}
      <Body>Status: {documentStatusLabel[status] ?? status}{doc.shared_at ? ` · shared ${new Date(doc.shared_at).toLocaleString()}` : ''}</Body>
      <Banner tone={original.tone}>Original PDF: {original.text}</Banner>
      <Row>
        <Button title="Preview" variant="secondary" onPress={() => void preview()} />
        <Button title="Share…" variant="secondary" onPress={() => void share()} />
        {canDocument && doc.status === 'generated' && !copies.length ? <Button title="I have shared it" variant="secondary" onPress={confirmShared} /> : null}
      </Row>

      <Label>Signed / stamped copy {copies.length ? `(${copies.length} page${copies.length > 1 ? 's' : ''})` : ''}</Label>
      {copies.length ? (
        <ScrollView horizontal contentContainerStyle={{ gap: space.sm }}>
          {copies.map((c) => <CopyThumb key={c.id} copy={c} pending={pending} />)}
        </ScrollView>
      ) : <Body muted>Not added yet. Ask the recipient to sign/stamp the slip, then add a photo or scan.</Body>}
      {canDocument ? (
        <Row>
          <Button title="📷 Camera" variant="secondary" busy={busy === 'camera'} onPress={() => void addCopies('camera')} />
          <Button title="🖼 Gallery" variant="secondary" busy={busy === 'gallery'} onPress={() => void addCopies('gallery')} />
          <Button title="📄 PDF" variant="secondary" busy={busy === 'pdf'} onPress={() => void addCopies('pdf')} />
        </Row>
      ) : null}
      {failed ? <Button title="Retry uploads now" variant="secondary" onPress={() => void processUploads()} /> : null}
    </View>
  );
}

function CopyThumb({ copy, pending }: { copy: CopyQ; pending: PendingQ[] }) {
  const state = uploadState(copy.storage_path, pending);
  const uri = localUri(copy.storage_path);
  const open = async () => {
    const local = await openLocal(copy.storage_path);
    if (local && copy.content_type === 'application/pdf') await Print.printAsync({ uri: local });
  };
  return (
    <View style={{ width: 96, gap: 2 }}>
      {copy.content_type !== 'application/pdf' && uri ? (
        <Image source={{ uri }} style={{ width: 96, height: 120, backgroundColor: colors.border }} />
      ) : (
        <Button title={copy.content_type === 'application/pdf' ? `PDF p.${copy.page_no}` : `Page ${copy.page_no}`} variant="secondary" onPress={() => void open()} />
      )}
      <Text style={{ fontSize: 11, color: state.tone === 'ok' ? colors.present : state.tone === 'error' ? colors.missing : colors.muted }}>
        {state.tone === 'ok' ? 'Uploaded' : state.tone === 'error' ? 'Upload failed' : 'Waiting'}
      </Text>
    </View>
  );
}
