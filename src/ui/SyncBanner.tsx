import { useQuery, useStatus } from '@powersync/react';
import { useEffect, useState } from 'react';

import { db } from '@/db/powersync';
import { Banner } from './components';

/** Tells the technician whether their work has reached the office yet. */
export function SyncBanner() {
  const status = useStatus();
  const [pendingChanges, setPendingChanges] = useState(0);
  const { data: files } = useQuery<{ n: number }>('SELECT count(*) AS n FROM pending_files');
  const { data: rejected } = useQuery<{ n: number }>('SELECT count(*) AS n FROM upload_errors');

  useEffect(() => {
    const read = () => db.getUploadQueueStats().then((s) => setPendingChanges(s.count)).catch(() => {});
    read();
    const t = setInterval(read, 4000);
    return () => clearInterval(t);
  }, []);

  const pendingFiles = files[0]?.n ?? 0;
  const rejectedCount = rejected[0]?.n ?? 0;
  const waiting = pendingChanges + pendingFiles;

  if (rejectedCount > 0) {
    return (
      <Banner tone="error">
        {rejectedCount} change(s) were refused by the server (for example, the job was already completed). They are kept on this phone — please tell the office.
      </Banner>
    );
  }
  if (!status.connected) {
    return (
      <Banner tone="warn">
        Offline — you can keep working. {waiting > 0 ? `${waiting} item(s) will upload when back online.` : 'Everything so far is uploaded.'}
      </Banner>
    );
  }
  if (waiting > 0) {
    return <Banner tone="warn">Uploading… {waiting} item(s) left.</Banner>;
  }
  return <Banner tone="ok">Online — all work uploaded.</Banner>;
}
