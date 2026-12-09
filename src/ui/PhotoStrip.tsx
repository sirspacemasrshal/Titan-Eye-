import { useQuery } from '@powersync/react';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { useAuth } from '@/lib/auth';
import { compressPhoto, localUri, saveImage } from '@/lib/files';
import { newId, nowIso } from '@/lib/ids';
import { Button } from './components';
import { colors, radius, space } from './theme';

type Parent =
  | { column: 'component_check_id'; id: string }
  | { column: 'assignment_item_id'; id: string }
  | { column: 'handover_id'; id: string };

/** Take a photo with the camera and keep a compressed local copy. Returns the local uri or null. */
export async function takePhoto(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Camera permission needed', 'Allow camera access in Android settings to take photos.');
    return null;
  }
  const result = await ImagePicker.launchCameraAsync({ quality: 0.8, mediaTypes: ['images'] });
  if (result.canceled) return null;
  return compressPhoto(result.assets[0].uri);
}

/** Supporting photos attached to one record (component check, item or handover). */
export function PhotoStrip({ parent, assignmentId, editable }: {
  parent: Parent; assignmentId: string; editable: boolean;
}) {
  const { userId } = useAuth();
  const [busy, setBusy] = useState(false);
  const { data: photos } = useQuery<{ id: string; storage_path: string }>(
    `SELECT id, storage_path FROM photos WHERE ${parent.column} = ? AND deleted_at IS NULL ORDER BY taken_at`,
    [parent.id],
  );

  const add = async () => {
    setBusy(true);
    try {
      const uri = await takePhoto();
      if (!uri) return;
      const id = newId();
      const path = await saveImage('photos', `${assignmentId}/${id}.jpg`, uri);
      await db.execute(
        `INSERT INTO photos (id, storage_path, taken_at, taken_by, ${parent.column}) VALUES (?, ?, ?, ?, ?)`,
        [id, path, nowIso(), userId, parent.id],
      );
    } catch (e) {
      Alert.alert('Photo not saved', String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      {photos.length > 0 ? (
        <ScrollView horizontal contentContainerStyle={{ gap: space.sm }}>
          {photos.map((p) => {
            const uri = localUri(p.storage_path);
            return uri ? (
              <Image key={p.id} source={{ uri }} style={styles.thumb} />
            ) : (
              <View key={p.id} style={[styles.thumb, styles.remote]}><Text style={styles.remoteText}>On server</Text></View>
            );
          })}
        </ScrollView>
      ) : null}
      {editable ? <Button title={busy ? 'Opening camera…' : '📷 Add photo'} variant="secondary" onPress={add} busy={busy} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 88, height: 88, borderRadius: radius, backgroundColor: colors.border },
  remote: { alignItems: 'center', justifyContent: 'center' },
  remoteText: { fontSize: 12, color: colors.muted },
});
