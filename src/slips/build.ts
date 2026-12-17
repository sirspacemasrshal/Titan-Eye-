// Receiving slips: pure functions from assignment data to slip content.
// No database or React here, so the rules can be tested on their own
// (scripts/test-slips.ts). The phone fills SlipInput from its local database.
//
// Rules (implementation prompt §4):
// - Pickup slip: one per location items leave from. Section 1 lists the Chair
//   Unit(s) and Optical Items picked up or worked on there; the transport
//   clause maps serial numbers to destinations; Lab Fittings follow in their
//   own list and are never described as dismantled or installed.
// - Service slip: a location with recorded dismantling/installation but no
//   items leaving it (e.g. installation only). No transport clause.
// - Drop slip: one per destination, listing only what a handover actually
//   delivered there. Installation is shown only if recorded.
// - Serial numbers (slip_no) are stored on the rows and never renumbered.
// - Every slip ends with FOR TITAN EYE PLUS; no acknowledgement or signature block.

export type SlipLocation = {
  id: string; type: string; name: string; store_code: string | null; address: string | null; city: string | null;
};

export type SlipUnit = {
  rowId: string; chairUnitId: string; slipNo: number | null; description: string;
  originId: string; destinationId: string; dismantledAt: string | null; installedAt: string | null;
};

export type SlipItem = {
  rowId: string; equipmentId: string; slipNo: number | null; description: string;
  category: 'optical_item' | 'lab_fitting'; sortOrder: number;
  originId: string; destinationId: string; dismantledAt: string | null; installedAt: string | null;
  condition: string | null;
};

/** A custody-moving handover line of this assignment (what was actually delivered where). */
export type Delivery = {
  assetType: 'chair_unit' | 'equipment'; assetId: string; toLocationId: string; at: string; handoverId: string;
  fromLocationId?: string; // where the handover took it from (links a pickup slip to its handover)
};

export type SlipInput = {
  assignmentDate: string; // ISO date/time used for pickup and service slips
  locations: Record<string, SlipLocation>;
  units: SlipUnit[];
  items: SlipItem[];
  deliveries: Delivery[];
  /** Route stop number of each place (location id -> 1, 2, ...), when the job has stops. */
  stopNo?: Record<string, number>;
};

export type SlipRow = { slipNo: number; description: string };
export type SlipBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'table'; rows: SlipRow[] };

export type SlipKind = 'pickup' | 'drop' | 'service';

export type Slip = {
  key: string; // kind:locationId — one slip per kind and location
  kind: SlipKind;
  locationId: string;
  title: string;
  date: string; // DD/MM/YYYY
  blocks: SlipBlock[];
  slipNos: number[]; // every serial number on the slip
  handoverId: string | null; // delivery handover (drop slips); the handover leaving the place (pickup slips), once recorded
  warnings: string[];
};

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** "TEP SAMPLE STORE A (TEP-A01), Sample address A, Chennai" or "MUNIRKA GODOWN, address". */
export function formatPlace(loc: SlipLocation | undefined): string {
  if (!loc) return '[UNKNOWN LOCATION]';
  const isStore = loc.type === 'titan_store';
  const bare = isStore ? loc.name.replace(/^(titan eye\+|tep)\s*/i, '') : loc.name;
  const name = (isStore ? `TEP ${bare}` : bare).toUpperCase() + (isStore && loc.store_code ? ` (${loc.store_code})` : '');
  return [name, loc.address, loc.city].filter((p) => p && p.trim()).join(', ');
}

const listNos = (nos: number[]) => [...nos].sort((a, b) => a - b).join(', ');

// ---------------------------------------------------------------------------
// Serial numbers
// ---------------------------------------------------------------------------

/**
 * Serial numbers for rows that do not have one yet. Existing numbers are kept;
 * new ones continue after the highest, in slip order (Chair Units, Optical
 * Items, Lab Fittings). Items recorded as Not Available get none.
 */
export function assignSlipNumbers(units: SlipUnit[], items: SlipItem[]): Map<string, number> {
  const used = [...units, ...items].map((r) => r.slipNo ?? 0);
  let next = Math.max(0, ...used) + 1;
  const result = new Map<string, number>();
  const ordered = [
    ...units,
    ...items.filter((i) => i.category === 'optical_item').sort((a, b) => a.sortOrder - b.sortOrder),
    ...items.filter((i) => i.category === 'lab_fitting').sort((a, b) => a.sortOrder - b.sortOrder),
  ];
  for (const row of ordered) {
    if (row.slipNo != null) continue;
    if ('condition' in row && row.condition === 'not_available') continue;
    result.set(row.rowId, next++);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

type Entry = {
  slipNo: number; description: string; kind: 'unit' | 'optical' | 'lab';
  assetType: Delivery['assetType']; assetId: string;
  originId: string; destinationId: string; dismantledAt: string | null; installedAt: string | null;
};

function entries(input: SlipInput): { list: Entry[]; unnumbered: number } {
  let unnumbered = 0;
  const list: Entry[] = [];
  for (const u of input.units) {
    if (u.slipNo == null) { unnumbered++; continue; }
    list.push({ slipNo: u.slipNo, description: u.description, kind: 'unit', assetType: 'chair_unit', assetId: u.chairUnitId,
      originId: u.originId, destinationId: u.destinationId, dismantledAt: u.dismantledAt, installedAt: u.installedAt });
  }
  for (const i of input.items) {
    if (i.condition === 'not_available') continue; // not there: not picked up, not delivered
    if (i.slipNo == null) { unnumbered++; continue; }
    list.push({ slipNo: i.slipNo, description: i.description, kind: i.category === 'lab_fitting' ? 'lab' : 'optical',
      assetType: 'equipment', assetId: i.equipmentId, originId: i.originId, destinationId: i.destinationId,
      dismantledAt: i.category === 'lab_fitting' ? null : i.dismantledAt,
      installedAt: i.category === 'lab_fitting' ? null : i.installedAt });
  }
  list.sort((a, b) => a.slipNo - b.slipNo);
  return { list, unnumbered };
}

const rows = (list: Entry[]): SlipRow[] => list.map((e) => ({ slipNo: e.slipNo, description: e.description }));

function sectionHeadings(blocks: SlipBlock[]): SlipBlock[] {
  let n = 0;
  return blocks.map((b) => (b.type === 'heading' ? { ...b, text: `${++n}. ${b.text}` } : b));
}

function workIntro(dismantled: boolean, installed: boolean, place: string, outgoing: boolean): string {
  if (dismantled && installed) return `The following items have been DISMANTLED AND INSTALLED at ${place}.`;
  if (dismantled) return `The following items have been DISMANTLED from ${place}.`;
  if (installed) return `The following items have been INSTALLED at ${place}.`;
  return outgoing ? `The following items have been COLLECTED from ${place}.` : `The following items are at ${place}.`;
}

/** Slip for a location items leave from (pickup) or are worked on without leaving (service). */
function originSlip(input: SlipInput, all: Entry[], locId: string): Slip | null {
  const here = all.filter((e) => e.originId === locId);
  const leaving = (e: Entry) => e.destinationId !== locId;
  const workedHere = (e: Entry) => !!e.dismantledAt || (!!e.installedAt && e.destinationId === locId);

  const section1 = here.filter((e) => e.kind !== 'lab' && (leaving(e) || workedHere(e)));
  const lab = here.filter((e) => e.kind === 'lab' && leaving(e));
  const outgoing = [...section1, ...lab].filter(leaving);
  if (section1.length === 0 && lab.length === 0) return null;

  const kind: SlipKind = outgoing.length > 0 ? 'pickup' : 'service';
  if (kind === 'service' && !section1.some(workedHere)) return null;

  const place = formatPlace(input.locations[locId]);
  const dismantled = section1.some((e) => !!e.dismantledAt);
  const installed = section1.some((e) => !!e.installedAt && e.destinationId === locId);
  const blocks: SlipBlock[] = [];

  if (section1.length > 0) {
    blocks.push({ type: 'paragraph', text: workIntro(dismantled, installed, place, outgoing.length > 0) });
    blocks.push({ type: 'heading', text: 'DETAILS OF ITEMS' });
    const units = section1.filter((e) => e.kind === 'unit');
    const optical = section1.filter((e) => e.kind === 'optical');
    if (units.length) blocks.push({ type: 'paragraph', text: units.length > 1 ? 'Chair Units' : 'Chair Unit' }, { type: 'table', rows: rows(units) });
    if (optical.length) blocks.push({ type: 'paragraph', text: 'Optical Items' }, { type: 'table', rows: rows(optical) });
  } else {
    blocks.push({ type: 'paragraph', text: `The Lab Fittings listed below have been COLLECTED from ${place}.` });
  }

  if (outgoing.length > 0) {
    blocks.push({ type: 'heading', text: 'EQUIPMENT TRANSPORTATION' });
    const byDest = new Map<string, Entry[]>();
    for (const e of outgoing) byDest.set(e.destinationId, [...(byDest.get(e.destinationId) ?? []), e]);
    const listed = section1.length + lab.length;
    const staying = section1.filter((e) => !leaving(e));

    if (byDest.size === 1 && outgoing.length === listed) {
      const [destId] = [...byDest.keys()];
      const subject = section1.length && lab.length
        ? 'The above-mentioned items and the Lab Fittings listed below are'
        : section1.length ? 'The above-mentioned items are' : 'The Lab Fittings listed below are';
      blocks.push({ type: 'paragraph', text: `${subject} being transported from ${place} to ${formatPlace(input.locations[destId])}.` });
    } else {
      const lead = outgoing.length === listed
        ? `The items are being transported from ${place} as follows, identified by their respective serial numbers:`
        : `Only the following items are being transported from ${place}, identified by their respective serial numbers:`;
      blocks.push({ type: 'paragraph', text: lead });
      for (const [destId, list] of byDest) {
        blocks.push({ type: 'paragraph', text: `S. No. ${listNos(list.map((e) => e.slipNo))}: to ${formatPlace(input.locations[destId])}.` });
      }
      if (staying.length) {
        blocks.push({ type: 'paragraph', text: `S. No. ${listNos(staying.map((e) => e.slipNo))}: remain at ${place}.` });
      }
    }
  }

  if (lab.length > 0) {
    blocks.push({ type: 'heading', text: 'LAB FITTINGS' }, { type: 'table', rows: rows(lab) });
  }

  const nos = [...section1, ...lab].map((e) => e.slipNo);
  return {
    key: `${kind}:${locId}`, kind, locationId: locId,
    title: `${kind === 'pickup' ? 'Pickup' : dismantled && installed ? 'Dismantling & installation' : installed ? 'Installation' : 'Dismantling'} slip — ${input.locations[locId]?.name ?? 'Unknown'}`,
    date: formatDate(input.assignmentDate),
    blocks: sectionHeadings(blocks), slipNos: nos, handoverId: null, warnings: [],
  };
}

/** Slip for a destination: only what was actually delivered there. */
function dropSlip(input: SlipInput, all: Entry[], destId: string): Slip | null {
  const allocated = all.filter((e) => e.destinationId === destId && e.originId !== destId);
  if (allocated.length === 0) return null;
  const deliveryOf = (e: Entry) =>
    input.deliveries
      .filter((d) => d.assetType === e.assetType && d.assetId === e.assetId && d.toLocationId === destId)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
  const delivered = allocated.filter((e) => deliveryOf(e));
  const pending = allocated.filter((e) => !deliveryOf(e));
  const place = formatPlace(input.locations[destId]);
  const warnings = pending.length
    ? [`S. No. ${listNos(pending.map((e) => e.slipNo))} not yet recorded as delivered (no handover to this destination), so not on this slip.`]
    : [];
  if (delivered.length === 0) {
    return { key: `drop:${destId}`, kind: 'drop', locationId: destId, title: `Drop slip — ${input.locations[destId]?.name ?? 'Unknown'}`,
      date: '', blocks: [], slipNos: [], handoverId: null, warnings };
  }

  const latest = delivered.map(deliveryOf).sort((a, b) => b!.at.localeCompare(a!.at))[0]!;
  const origins = [...new Set(delivered.map((e) => e.originId))].map((id) => formatPlace(input.locations[id]));
  const installed = delivered.filter((e) => e.kind !== 'lab' && e.installedAt);
  const received = delivered.filter((e) => e.kind !== 'lab' && !e.installedAt);
  const lab = delivered.filter((e) => e.kind === 'lab');

  const blocks: SlipBlock[] = [
    { type: 'paragraph', text: `The following items have been delivered from ${origins.join(' and ')} to ${place}.` },
  ];
  if (installed.length) blocks.push({ type: 'heading', text: 'DETAILS OF ITEMS INSTALLED' }, { type: 'table', rows: rows(installed) });
  if (received.length) {
    const hasUnit = received.some((e) => e.kind === 'unit');
    const hasOptical = received.some((e) => e.kind === 'optical');
    const heading = hasUnit && hasOptical ? 'CHAIR UNIT AND OPTICAL ITEMS RECEIVED' : hasUnit ? 'CHAIR UNIT RECEIVED' : 'OPTICAL ITEMS RECEIVED';
    blocks.push({ type: 'heading', text: heading }, { type: 'table', rows: rows(received) });
  }
  if (lab.length) blocks.push({ type: 'heading', text: 'LAB FITTINGS RECEIVED' }, { type: 'table', rows: rows(lab) });

  return {
    key: `drop:${destId}`, kind: 'drop', locationId: destId,
    title: `Drop slip — ${input.locations[destId]?.name ?? 'Unknown'}`,
    date: formatDate(latest.at), blocks: sectionHeadings(blocks), slipNos: delivered.map((e) => e.slipNo),
    handoverId: latest.handoverId, warnings,
  };
}

/** All slips this assignment's data supports, plus warnings. Rows need slip numbers first. */
export function buildSlips(input: SlipInput): { slips: Slip[]; unnumbered: number } {
  const { list, unnumbered } = entries(input);
  const origins = [...new Set(list.map((e) => e.originId))];
  const destinations = [...new Set(list.map((e) => e.destinationId))];
  const slips: Slip[] = [];
  for (const id of origins) {
    const s = originSlip(input, list, id);
    if (s) slips.push(s);
  }
  for (const id of destinations) {
    const s = dropSlip(input, list, id);
    if (s) slips.push(s);
  }
  // A pickup slip belongs to the latest handover that took its items away from that place.
  for (const s of slips.filter((x) => x.kind === 'pickup')) {
    const leaving = list.filter((e) => e.originId === s.locationId && e.destinationId !== s.locationId);
    const out = input.deliveries
      .filter((d) => d.fromLocationId === s.locationId && leaving.some((e) => e.assetType === d.assetType && e.assetId === d.assetId))
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    if (out) s.handoverId = out.handoverId;
  }
  for (const s of slips) {
    const loc = input.locations[s.locationId];
    if (loc && !loc.address) s.warnings.push(`No address is recorded for ${loc.name}; the slip shows its name only.`);
  }
  // With route stops: name the stop in the title and keep route order.
  const stopNo = input.stopNo;
  if (stopNo) {
    for (const s of slips) {
      const n = stopNo[s.locationId];
      if (n) s.title = s.title.replace(' — ', ` — Stop ${n}: `);
    }
    const rank = (s: Slip) => (stopNo[s.locationId] ?? 999) * 10 + (s.kind === 'drop' ? 0 : 1);
    slips.sort((a, b) => rank(a) - rank(b));
  }
  return { slips, unnumbered };
}

// ---------------------------------------------------------------------------
// HTML (for expo-print)
// ---------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Additional Notes go after the slip content, just above FOR TITAN EYE PLUS. */
const notesText = (notes?: string | null) => (notes && notes.trim() ? notes.trim() : null);

/** engineer: the job's service engineer, printed above FOR TITAN EYE PLUS. */
export function renderSlipHtml(slip: Slip, notes?: string | null, engineer?: string | null): string {
  const body = slip.blocks
    .map((b) => {
      if (b.type === 'heading') return `<h2>${esc(b.text)}</h2>`;
      if (b.type === 'paragraph') return `<p>${esc(b.text)}</p>`;
      return `<table><thead><tr><th class="no">S. No.</th><th>Description</th></tr></thead><tbody>${b.rows
        .map((r) => `<tr><td class="no">${r.slipNo}</td><td>${esc(r.description)}</td></tr>`)
        .join('')}</tbody></table>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 12pt; color: #000; }
  .center { text-align: center; font-weight: bold; text-decoration: underline; margin: 0 0 12pt; }
  .date { text-align: right; font-weight: bold; margin-bottom: 14pt; }
  h2 { font-size: 12pt; margin: 16pt 0 6pt; }
  p { margin: 6pt 0; line-height: 1.4; }
  table { width: 100%; border-collapse: collapse; margin: 4pt 0 8pt; }
  th, td { border: 1px solid #000; padding: 4pt 6pt; text-align: left; }
  .no { width: 14%; text-align: center; }
  .notes { white-space: pre-wrap; }
  .engineer { margin-top: 18pt; }
  .sign { margin-top: 48pt; font-weight: bold; }
</style></head>
<body>
<p class="center">TO WHOMSOEVER IT MAY CONCERN</p>
<p class="date">DATED: ${esc(slip.date)}</p>
${body}
${notesText(notes) ? `<h2>ADDITIONAL NOTES</h2>\n<p class="notes">${esc(notesText(notes)!)}</p>` : ''}
${engineer && engineer.trim() ? `<p class="engineer">Service Engineer: ${esc(engineer.trim())}</p>` : ''}
<p class="sign">FOR TITAN EYE PLUS</p>
</body></html>`;
}

/** Plain-text version (tests, logs). */
export function renderSlipText(slip: Slip, notes?: string | null, engineer?: string | null): string {
  const lines = ['TO WHOMSOEVER IT MAY CONCERN', `DATED: ${slip.date}`];
  for (const b of slip.blocks) {
    if (b.type === 'table') lines.push(...b.rows.map((r) => `  ${r.slipNo}. ${r.description}`));
    else lines.push(b.text);
  }
  if (notesText(notes)) lines.push('ADDITIONAL NOTES', notesText(notes)!);
  if (engineer && engineer.trim()) lines.push(`Service Engineer: ${engineer.trim()}`);
  lines.push('FOR TITAN EYE PLUS');
  return lines.join('\n');
}
