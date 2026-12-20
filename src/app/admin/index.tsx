import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { type AssignmentListRow, listAssignments } from '@/admin/api';
import { statusLabel } from '@/ui/labels';

const filters = ['Open', 'Completed', 'All'] as const;
type Filter = (typeof filters)[number];
const matches = (r: AssignmentListRow, filter: Filter) =>
  filter === 'All' ||
  (filter === 'Completed' ? r.status === 'completed' : r.status === 'draft' || r.status === 'in_progress');
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function AssignmentList() {
  const [rows, setRows] = useState<AssignmentListRow[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('Open');
  const [query, setQuery] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setError('');
      listAssignments()
        .then((data) => {
          if (active) setRows(data);
        })
        .catch((e: Error) => {
          if (active) setError(e.message);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const term = query.trim().toLowerCase();
  const results = (rows ?? []).filter(
    (r) =>
      !term ||
      [r.store?.name, r.store?.store_code, r.engineer?.full_name, r.notes]
        .join(' ')
        .toLowerCase()
        .includes(term),
  );
  const shown = results.filter((r) => matches(r, filter));

  return (
    <main className="te te-jobs">
      <div className="te-wrap">
        <div className="te-heading">
          <h1>Service jobs</h1>
          <Link className="te-action" href="/admin/new">
            <span aria-hidden="true">+</span> New service job
          </Link>
        </div>
        <section className="te-list">
          <div className="te-toolbar">
            <div className="te-tabs" role="group" aria-label="Job status">
              {filters.map((f) => (
                <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f}
                  {rows && <span>{results.filter((r) => matches(r, f)).length}</span>}
                </button>
              ))}
            </div>
            <label className="te-search">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                width="18"
                height="18"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
              <input
                type="search"
                value={query}
                aria-label="Search jobs"
                placeholder="Search store, engineer or notes"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          {error && (
            <div role="alert" className="te-error">
              {error}
            </div>
          )}
          {!error && !rows && (
            <div className="te-empty" role="status">
              Loading jobs…
            </div>
          )}
          {rows && shown.length > 0 && (
            <>
              <div className="te-grid te-columns" aria-hidden="true">
                <span>Assigned store</span>
                <span>Engineer</span>
                <span>Scheduled date</span>
                <span>Status</span>
              </div>
              {shown.map((r) => (
                <Link
                  key={r.id}
                  className="te-grid te-job"
                  href={{ pathname: '/admin/[id]', params: { id: r.id } }}
                >
                  <span className="te-store">
                    {r.store?.name ?? 'Store'}
                    {(r.store?.store_code || r.notes) && (
                      <small>{[r.store?.store_code, r.notes].filter(Boolean).join(' · ')}</small>
                    )}
                  </span>
                  <span>{r.engineer?.full_name || 'Unassigned'}</span>
                  <span>
                    {r.scheduled_date ? date.format(new Date(r.scheduled_date + 'T00:00:00')) : 'Unscheduled'}
                  </span>
                  <span className={'te-pill ' + r.status}>{statusLabel[r.status]}</span>
                  <span className="te-arrow" aria-hidden="true">
                    ›
                  </span>
                </Link>
              ))}
            </>
          )}
          {!error && rows && !shown.length && (
            <div className="te-empty" role="status">
              <svg
                viewBox="0 0 48 48"
                width="48"
                height="48"
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <rect x="9" y="8" width="30" height="36" rx="5" />
                <rect x="17" y="4" width="14" height="8" rx="3" fill="white" />
                <path d="m16 23 3 3 6-7m-9 15h16m-4-10h4" />
              </svg>
              <h2>
                {term
                  ? 'No matching jobs'
                  : filter === 'All'
                    ? 'No service jobs yet'
                    : 'No ' + filter.toLowerCase() + ' jobs'}
              </h2>
              {term ? (
                <button onClick={() => setQuery('')}>Clear search</button>
              ) : rows.length ? (
                <button onClick={() => setFilter('All')}>View all jobs</button>
              ) : (
                <span>Create a service job to assign a store and engineer.</span>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
