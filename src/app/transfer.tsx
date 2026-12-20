// Send & receive jobs: the only way work moves between the phones and the
// admin web app. Sending packs the chosen jobs (with photos, signatures and
// slips) into one file; receiving merges a file in, newer work winning.
import { useQuery } from '@powersync/react';
import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/errors';
import { type JobPlan, type JobSendState, sendStates, type Sql } from '@/transfer/bundle';
import { exportJobs, importJobFile, type OpenedFile, openJobFile } from '@/transfer/jobFiles';
import { Banner, Body, Button, Card, Screen, styles, Title } from '@/ui/components';
import { Glyph, kit, StatusBadge } from '@/ui/FieldKit';
import { statusLabel } from '@/ui/labels';
import { colors } from '@/ui/theme';

type JobRow = { id: string; status: string; scheduled_date: string | null; store: string | null };

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

function sendLabel(s: JobSendState | undefined): { text: string; color: string } {
  switch (s?.state) {
    case 'sent': return { text: `Sent ${when(s.at)}`, color: colors.present };
    case 'received': return { text: `Received ${when(s.at)}`, color: colors.present };
    case 'changed': return { text: `Changed since ${when(s.at)}`, color: colors.damaged };
    default: return { text: 'Not sent yet', color: colors.damaged };
  }
}

function planLabel(j: JobPlan): string {
  switch (j.state) {
    case 'new': return 'New job';
    case 'update': return `Newer work in the file: will be updated${j.kept ? ' (newer work on this device is kept)' : ''}`;
    case 'older': return 'This device already has newer work: kept as it is';
    default: return 'Already up to date';
  }
}

const unsent = (s: JobSendState | undefined) => !s || s.state === 'never' || s.state === 'changed';

export default function TransferScreen() {
  const { session, loading } = useAuth();
  const { data: jobs } = useQuery<JobRow>(
    `SELECT a.id, a.status, a.scheduled_date, l.name AS store
     FROM assignments a LEFT JOIN locations l ON l.id = a.store_location_id
     ORDER BY a.updated_at DESC`,
  );
  const [states, setStates] = useState<Map<string, JobSendState>>(new Map());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const [busy, setBusy] = useState<'send' | 'open' | 'import' | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error' | 'warn'; text: string } | null>(null);

  const refresh = useCallback(() => {
    sendStates(db as unknown as Sql).then(setStates).catch((e) => setMessage({ tone: 'error', text: errorText(e) }));
  }, []);
  useFocusEffect(refresh);

  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const notSent = jobs.filter((j) => unsent(states.get(j.id))).map((j) => j.id);

  async function send() {
    setBusy('send');
    setMessage(null);
    try {
      const r = await exportJobs([...picked]);
      setPicked(new Set());
      const missing = r.missingFiles ? ` ${r.missingFiles} file(s) were not on this device and are not included.` : '';
      setMessage({
        tone: r.missingFiles ? 'warn' : 'ok',
        text: `Job file made: ${r.jobs} job(s), ${r.files} file(s), ${r.sizeKb >= 1024 ? `${(r.sizeKb / 1024).toFixed(1)} MB` : `${r.sizeKb} KB`}.${missing}`,
      });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function open() {
    setBusy('open');
    setMessage(null);
    try {
      setOpened(await openJobFile());
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e) });
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    if (!opened) return;
    setBusy('import');
    try {
      await importJobFile(opened.bundle);
      const { plan } = opened;
      const count = (s: JobPlan['state']) => plan.jobs.filter((j) => j.state === s).length;
      setMessage({
        tone: 'ok',
        text: `Imported ${plan.jobs.length} job(s): ${count('new')} new, ${count('update')} updated, ${count('same') + count('older')} unchanged.`,
      });
      setOpened(null);
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  return (
    <Screen>
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}

      <Card>
        <Title>Receive jobs</Title>
        <Body muted>
          Open a job file sent to you. Jobs you already have are updated only where the file has newer work;
          nothing on this device is deleted.
        </Body>
        {opened ? (
          <View style={{ gap: 10 }}>
            <Body>
              From {opened.bundle.from.name ?? 'unknown'} · made {when(opened.bundle.exported_at)} · {opened.newFiles} file(s)
            </Body>
            {opened.plan.jobs.map((j) => (
              <View key={j.id} style={{ gap: 4, borderTopWidth: 1, borderColor: colors.border, paddingTop: 8 }}>
                <View style={[kit.inline, { justifyContent: 'space-between', gap: 8 }]}>
                  <Text style={[styles.navTitle, { flex: 1 }]}>{j.store ?? 'Service Job'}</Text>
                  {j.status ? <StatusBadge status={j.status} /> : null}
                </View>
                <Text style={{ color: j.state === 'new' || j.state === 'update' ? colors.primary : colors.muted, fontWeight: '600' }}>
                  {planLabel(j)}
                </Text>
              </View>
            ))}
            {opened.plan.jobs.length === 0 ? <Body muted>This file has no jobs.</Body> : null}
            <Button title={`Import ${opened.plan.jobs.length} job(s)`} onPress={() => void runImport()} busy={busy === 'import'} disabled={!opened.plan.jobs.length} />
            <Button title="Cancel" variant="secondary" onPress={() => setOpened(null)} disabled={busy === 'import'} />
          </View>
        ) : (
          <Button title="Open a job file" variant="secondary" onPress={() => void open()} busy={busy === 'open'} />
        )}
      </Card>

      <Card>
        <Title>Send jobs</Title>
        <Body muted>
          {Platform.OS === 'web'
            ? 'Choose the jobs to send. The job file is downloaded; send it by email or WhatsApp Web.'
            : 'Choose the jobs to send, then pick WhatsApp, Gmail, Drive or Quick Share. Photos, signatures and slips go in the same file.'}
        </Body>
        {jobs.length ? (
          <View style={[kit.inline, { gap: 8, flexWrap: 'wrap' }]}>
            <Button title={`Select not sent (${notSent.length})`} variant="secondary" onPress={() => setPicked(new Set(notSent))} disabled={!notSent.length} />
            <Button title="Clear" variant="secondary" onPress={() => setPicked(new Set())} disabled={!picked.size} />
          </View>
        ) : (
          <Body muted>No jobs on this device yet.</Body>
        )}
        {jobs.map((j) => {
          const on = picked.has(j.id);
          const label = sendLabel(states.get(j.id));
          return (
            <Pressable
              key={j.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(j.id)}
              style={({ pressed }) => [
                kit.inline,
                { gap: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.border },
                pressed && { opacity: 0.7 },
              ]}
            >
              <View
                style={{
                  width: 26, height: 26, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
                  borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card,
                }}
              >
                {on ? <Glyph name="check" size={18} color={colors.primaryText} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.navTitle}>{j.store ?? 'Service Job'}</Text>
                <Text style={{ fontSize: 13, color: colors.muted }}>
                  {[statusLabel[j.status as keyof typeof statusLabel] ?? j.status, j.scheduled_date].filter(Boolean).join(' · ')}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '600', color: label.color }}>{label.text}</Text>
              </View>
            </Pressable>
          );
        })}
        {jobs.length ? (
          <Button
            title={picked.size ? `Send ${picked.size} job(s)` : 'Choose jobs to send'}
            onPress={() => void send()}
            disabled={!picked.size}
            busy={busy === 'send'}
          />
        ) : null}
      </Card>
    </Screen>
  );
}
