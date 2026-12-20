// Tests for the receiving-slip rules (src/slips/build.ts). No database needed.
// Usage: npm run test:slips
import {
  assignSlipNumbers, buildSlips, renderSlipHtml, renderSlipText, slipFontSize,
  type Delivery, type Slip, type SlipInput, type SlipItem, type SlipLocation, type SlipUnit,
} from '../src/slips/build';

let failures = 0;
function check(ok: boolean, label: string, extra?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${label}${!ok && extra !== undefined ? ` — ${JSON.stringify(extra)}` : ''}`);
}
const same = (a: number[], b: number[]) => JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify([...b].sort((x, y) => x - y));
const tableNos = (slip: Slip, heading: string) => {
  const i = slip.blocks.findIndex((b) => b.type === 'heading' && b.text.endsWith(heading));
  if (i < 0) return [];
  const t = slip.blocks.slice(i + 1).find((b) => b.type === 'table');
  return t && t.type === 'table' ? t.rows.map((r) => r.slipNo) : [];
};
const sectionNos = (slip: Slip, heading: string, label: string) => {
  // a sub-table under "DETAILS OF ITEMS" introduced by a paragraph label (Chair Unit / Optical Items)
  const i = slip.blocks.findIndex((b) => b.type === 'paragraph' && b.text === label);
  const t = i >= 0 ? slip.blocks[i + 1] : undefined;
  return heading && t && t.type === 'table' ? t.rows.map((r) => r.slipNo) : [];
};
const text = (slip: Slip) => renderSlipText(slip);

// ---------------------------------------------------------------------------
// Fixture (prompt §4.5): test data only, not production data.
// ---------------------------------------------------------------------------
const loc = (id: string, type: string, name: string, address: string | null, code: string | null = null): SlipLocation =>
  ({ id, type, name, store_code: code, address, city: address ? 'Delhi' : null });
const P = loc('P', 'titan_store', 'Titan Eye+ Rajouri Garden', '12 Main Market, Rajouri Garden', 'TEP-RG1');
const N = loc('N', 'titan_store', 'Titan Eye+ Noida', 'Sector 18 Market, Noida', 'TEP-NO1');
const M = loc('M', 'company_office', 'Munirka Godown', 'Plot 4, Munirka');
const V = loc('V', 'company_vehicle', 'Company Vehicle', null);
const locations = { P, N, M, V };

const T0 = '2026-12-15T10:00:00.000Z';
const unit: SlipUnit = { rowId: 'u1', chairUnitId: 'cu1', slipNo: null, description: 'Chair Unit — Doctor, Plantech (TEP-CU-0009)',
  originId: 'P', destinationId: 'M', dismantledAt: T0, installedAt: null };

const optical = (id: string, name: string, sort: number, extra: Partial<SlipItem> = {}): SlipItem => ({
  rowId: id, equipmentId: `e-${id}`, slipNo: null, description: name, category: 'optical_item', sortOrder: sort,
  originId: 'P', destinationId: 'N', dismantledAt: T0, installedAt: null, condition: 'present', ...extra });
const lab = (id: string, name: string, sort: number, extra: Partial<SlipItem> = {}): SlipItem => ({
  rowId: id, equipmentId: `e-${id}`, slipNo: null, description: name, category: 'lab_fitting', sortOrder: sort,
  originId: 'P', destinationId: 'N', dismantledAt: null, installedAt: null, condition: 'present', ...extra });

const items: SlipItem[] = [
  optical('o1', 'Trial Lens Set', 1),
  optical('o2', 'Slit Lamp', 2),
  optical('o3', 'Auto Refractometer', 3),
  optical('o4', 'Lensmeter', 4),
  optical('o5', 'Vision Chart (LED)', 5),
  lab('l1', 'Pupilometer / PD Meter', 1), lab('l2', 'Optical Frame Warmer', 2), lab('l3', 'Ultrasonic Cleaner', 3),
  lab('l4', 'Rimless Lens Drilling Machine', 4), lab('l5', 'Optical Fitting Tools & Instruments', 5),
  lab('l6', 'Supra Frame Grooming Machine', 6), lab('l7', 'Optical Lens Marking Machine', 7),
  lab('l8', 'Lens Demo Drill Machine', 8),
  lab('l9', 'Semi-Automatic Lens Edger (Visionstar HY-6100)', 9, { destinationId: 'M' }),
];

function numbered(units: SlipUnit[], list: SlipItem[]) {
  const nos = assignSlipNumbers(units, list);
  return {
    units: units.map((u) => ({ ...u, slipNo: u.slipNo ?? nos.get(u.rowId) ?? null })),
    items: list.map((i) => ({ ...i, slipNo: i.slipNo ?? nos.get(i.rowId) ?? null })),
  };
}

function deliveriesFor(units: SlipUnit[], list: SlipItem[], skip: string[] = []): Delivery[] {
  const out: Delivery[] = [];
  for (const u of units) {
    out.push({ assetType: 'chair_unit', assetId: u.chairUnitId, toLocationId: 'V', at: T0, handoverId: 'h-pick' });
    if (!skip.includes(u.rowId)) out.push({ assetType: 'chair_unit', assetId: u.chairUnitId, toLocationId: u.destinationId, at: '2026-12-16T09:00:00.000Z', handoverId: `h-${u.destinationId}` });
  }
  for (const i of list) {
    out.push({ assetType: 'equipment', assetId: i.equipmentId, toLocationId: 'V', at: T0, handoverId: 'h-pick' });
    if (!skip.includes(i.rowId)) out.push({ assetType: 'equipment', assetId: i.equipmentId, toLocationId: i.destinationId, at: '2026-12-16T09:00:00.000Z', handoverId: `h-${i.destinationId}` });
  }
  return out;
}

const fx = numbered([unit], items);
const input: SlipInput = { assignmentDate: T0, locations, units: fx.units, items: fx.items, deliveries: deliveriesFor(fx.units, fx.items) };
const savedName = "Titan Eye+ Anna Nagar, Chennai - 600040";
for (const id of ["P", "unrelated"]) {
  const result = buildSlips({ ...input, assignedStoreId: id, locations: { ...locations, [id]: { ...P, id, name: savedName } } });
  check(result.slips.every(s => text(s).includes(savedName) && renderSlipHtml(s).includes(savedName) && !text(s).includes("TEP ANNA")), "Saved assigned name in text and HTML for " + id);
}
const { slips } = buildSlips(input);
const pickup = slips.find((s) => s.kind === 'pickup')!;
const noida = slips.find((s) => s.key === 'drop:N')!;
const munirka = slips.find((s) => s.key === 'drop:M')!;
const no = (rowId: string) => [...fx.units, ...fx.items].find((r) => r.rowId === rowId)!.slipNo!;
const opticalNos = ['o1', 'o2', 'o3', 'o4', 'o5'].map(no);
const labNoidaNos = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'].map(no);

console.log('— Fixture: Chair Unit + 5 Optical Items + 9 Lab Fittings; Noida and Munirka');
check(slips.filter((s) => s.kind === 'pickup').length === 1, 'One pickup slip for the one pickup store');
check(slips.filter((s) => s.kind === 'drop').length === 2, 'One drop slip per destination (Noida, Munirka); none for the vehicle', slips.map((s) => s.key));
check(no('u1') === 1 && same(opticalNos, [2, 3, 4, 5, 6]) && no('l9') === 15, 'Serial numbers: Chair Unit, Optical Items, then Lab Fittings');
check(text(pickup).includes('DISMANTLED from TEP RAJOURI GARDEN (TEP-RG1), 12 Main Market, Rajouri Garden, Delhi'), 'Pickup wording: DISMANTLED from the store with full address', text(pickup));
check(same(sectionNos(pickup, 'DETAILS', 'Chair Unit'), [1]) && same(sectionNos(pickup, 'DETAILS', 'Optical Items'), opticalNos),
  'Pickup service section: Chair Unit and the five Optical Items');
check(same(tableNos(pickup, 'LAB FITTINGS'), [...labNoidaNos, 15]), 'Pickup: all nine Lab Fittings in their own list');
{
  const blocks = pickup.blocks.map((b) => (b.type === 'table' ? 'table' : b.text));
  const iTransport = blocks.findIndex((b) => b.endsWith('EQUIPMENT TRANSPORTATION'));
  const iLab = blocks.findIndex((b) => b.endsWith('LAB FITTINGS'));
  check(iTransport > 0 && iLab > iTransport, 'Lab Fittings come below the transportation clause', blocks);
  check(blocks[iTransport] === '2. EQUIPMENT TRANSPORTATION' && blocks[iLab] === '3. LAB FITTINGS', 'Sections numbered 1–3');
}
check(text(pickup).includes(`S. No. ${[...opticalNos, ...labNoidaNos].join(', ')}: to TEP NOIDA (TEP-NO1)`)
  && text(pickup).includes('S. No. 1, 15: to MUNIRKA GODOWN, Plot 4, Munirka, Delhi'),
  'Transport clause maps serial numbers to each destination', text(pickup));
check(!/only the following/i.test(text(pickup)), 'All items transported: no "only selected" wording');
check(!/(dismantled|installed)[^\n]*\n[^\n]*lab/i.test(text(pickup)) && !pickup.blocks.some((b) => b.type !== 'table' && /lab fittings.*(dismantled|installed)/i.test(b.text)),
  'Lab Fittings are never described as dismantled or installed');

check(same(noida.slipNos, [...opticalNos, ...labNoidaNos]), 'Noida drop: five Optical Items and eight Lab Fittings', noida.slipNos);
check(!noida.slipNos.includes(1) && !noida.slipNos.includes(15), 'Noida drop: no Chair Unit, no Semi-Automatic Edger');
check(same(tableNos(noida, 'OPTICAL ITEMS RECEIVED'), opticalNos) && same(tableNos(noida, 'LAB FITTINGS RECEIVED'), labNoidaNos),
  'Noida drop: separate Optical Items and Lab Fittings sections');
check(!/dismantl|install/i.test(text(noida)), 'Noida drop: no dismantling/installation wording when none recorded');
check(text(noida).includes('delivered from TEP RAJOURI GARDEN') && text(noida).includes('to TEP NOIDA'), 'Drop slip states origin and destination');
check(same(munirka.slipNos, [1, 15]), 'Munirka drop: Chair Unit and Semi-Automatic Edger only', munirka.slipNos);
check(tableNos(munirka, 'OPTICAL ITEMS RECEIVED').length === 0 && same(tableNos(munirka, 'CHAIR UNIT RECEIVED'), [1]) && same(tableNos(munirka, 'LAB FITTINGS RECEIVED'), [15]),
  'Munirka drop: empty categories hidden');
check(munirka.date === '16/12/2026' && pickup.date === '15/12/2026', 'Header dates DD/MM/YYYY (pickup: assignment date; drop: delivery date)');

for (const s of slips) {
  const t = text(s);
  check(t.startsWith('TO WHOMSOEVER IT MAY CONCERN\nDATED: ') && t.endsWith('FOR TITAN EYE PLUS'), `${s.key}: header and ends with FOR TITAN EYE PLUS`);
  check(!/signature|stamp|acknowledg|received by|receiver/i.test(t), `${s.key}: no acknowledgement / signature / stamp block`);
  check(renderSlipHtml(s).trim().endsWith('<p class="sign">FOR TITAN EYE PLUS</p>\n</body></html>'), `${s.key}: HTML ends with FOR TITAN EYE PLUS`);
}

console.log('— Installation recorded at Noida');
{
  const list = fx.items.map((i) => (i.rowId === 'o2' ? { ...i, installedAt: '2026-12-16T11:00:00.000Z' } : i));
  const s = buildSlips({ ...input, items: list }).slips.find((x) => x.key === 'drop:N')!;
  check(same(tableNos(s, 'DETAILS OF ITEMS INSTALLED'), [no('o2')]) && !tableNos(s, 'OPTICAL ITEMS RECEIVED').includes(no('o2')),
    'Installed Optical Item moves to "DETAILS OF ITEMS INSTALLED"');
  check(same(tableNos(s, 'LAB FITTINGS RECEIVED'), labNoidaNos), 'Lab Fittings stay in their received section');
}

const clause = 'successfully installed in working condition.';
check(slips.every(s => !text(s).includes(clause)), 'No working-condition statement without installation');
for (const deliveries of [[], input.deliveries]) {
  const items = fx.items.map(i => i.rowId === 'o2' ? { ...i, installedAt: T0 } : i);
  const result = buildSlips({ ...input, items, deliveries }).slips;
  const drop = result.find(s => s.key === 'drop:N')!;
  check(renderSlipHtml(drop).includes(`(S. No. ${no('o2')}) was ${clause}`) &&
    result.filter(s => s !== drop).every(s => !text(s).includes(clause)), 'Only installed serials at destination, independent of handover');
}

console.log('— Delivery not yet recorded');
{
  const s = buildSlips({ ...input, deliveries: deliveriesFor(fx.units, fx.items, ['l9']) }).slips.find((x) => x.key === 'drop:M')!;
  check(same(s.slipNos, [1, 15]) && !s.warnings.length && !/handover/i.test(text(s) + renderSlipHtml(s)) && !s.handoverId,
    'Partial handover includes all planned items without pending details');
  const destination = 'Titan Eye+ Anna Nagar, Chennai - 600040';
  const planned = buildSlips({ ...input, deliveries: [], assignedStoreId: 'P',
    locations: { ...locations, N: { ...N, type: 'other', name: destination } } }).slips;
  const drop = planned.find(row => row.key === 'drop:N')!;
  check(same(drop.slipNos, noida.slipNos) && drop.date === pickup.date && drop.handoverId === null,
    'Drop PDF is available before any handover and uses job date');
  check(!/have been delivered|RECEIVED/.test(text(drop)) && !/handover/i.test(text(drop) + renderSlipHtml(drop)),
    'Planned slip omits handover details and makes no delivery claim');
  check(planned.filter(row => row.key !== 'drop:M').every(row =>
    renderSlipHtml(row).includes(destination) && !text(row).includes('Sector 18 Market')),
    'Pickup and drop print the same concise destination');
  check(slipFontSize(drop) > slipFontSize(drop, 'Long notes '.repeat(250)) && slipFontSize(drop, 'x'.repeat(5000)) === 8,
    'Font shrinks for long slips with an eight point floor');
}

console.log('— Dismantle only (everything stays at the store)');
{
  const u = { ...unit, slipNo: 1, destinationId: 'P' };
  const list = [optical('o1', 'Slit Lamp', 2, { slipNo: 2, destinationId: 'P' }), lab('l1', 'Ultrasonic Cleaner', 3, { slipNo: 3, destinationId: 'P' })];
  const r = buildSlips({ assignmentDate: T0, locations, units: [u], items: list, deliveries: [] }).slips;
  check(r.length === 1 && r[0].kind === 'service', 'One service slip, no pickup or drop slip', r.map((s) => s.key));
  check(text(r[0]).includes('DISMANTLED from TEP RAJOURI GARDEN'), 'Wording: DISMANTLED from');
  check(r[0].title.startsWith('Dismantling slip'), 'Dismantling alone keeps its title');
  check(!/TRANSPORT/i.test(text(r[0])), 'No transportation clause when nothing is transported');
  check(!r[0].slipNos.includes(3), 'Lab Fitting that stays is not on the slip');
}

console.log('— Installation only');
{
  const u = { ...unit, slipNo: 1, originId: 'P', destinationId: 'P', dismantledAt: null, installedAt: T0 };
  const r = buildSlips({ assignmentDate: T0, locations, units: [u], items: [], deliveries: [] }).slips;
  check(renderSlipHtml(r[0]).includes(clause), 'Installation PDF includes working condition');
  check(r.length === 1 && r[0].kind === 'service' && text(r[0]).includes('INSTALLED at TEP RAJOURI GARDEN') && !/DISMANTLED/.test(text(r[0])),
    'Service slip with INSTALLED at, no pickup slip invented', r.map((s) => text(s)));
}

console.log('— Dismantle and re-install at the same store');
{
  const u = { ...unit, slipNo: 1, destinationId: 'P', installedAt: T0 };
  const r = buildSlips({ assignmentDate: T0, locations, units: [u], items: [], deliveries: [] }).slips;
  check(text(r[0]).includes(clause), 'Combined service includes installation clause');
  check(r.length === 1 && text(r[0]).includes('DISMANTLED AND INSTALLED at TEP RAJOURI GARDEN'), 'Wording: DISMANTLED AND INSTALLED at');
}

console.log('— Only selected items transported');
{
  const list = [
    optical('o1', 'Trial Lens Set', 1, { slipNo: 2, destinationId: 'P' }),
    optical('o2', 'Slit Lamp', 2, { slipNo: 3 }),
    optical('o3', 'Lensmeter', 4, { slipNo: 4, destinationId: 'P' }),
  ];
  const u = { ...unit, slipNo: 1, destinationId: 'P' };
  const r = buildSlips({ assignmentDate: T0, locations, units: [u], items: list, deliveries: [] }).slips;
  const p = r.find((s) => s.kind === 'pickup')!;
  check(text(p).includes('Only the following items are being transported') && text(p).includes('S. No. 3: to TEP NOIDA'),
    'Selected-items wording names the serial numbers', text(p));
  check(text(p).includes('S. No. 1, 2, 4: remain at TEP RAJOURI GARDEN'), 'Items staying are not shown as transported');
}

console.log('— Not Available items and stable numbers');
{
  const list = [optical('o1', 'Slit Lamp', 2, { slipNo: 2 }), optical('o2', 'Lensmeter', 4, { condition: 'not_available' }), lab('l1', 'Ultrasonic Cleaner', 3)];
  const nos = assignSlipNumbers([{ ...unit, slipNo: 1 }], list);
  check(!nos.has('o2') && nos.get('l1') === 3, 'Not Available item gets no number; new rows continue after the highest');
  const again = assignSlipNumbers([{ ...unit, slipNo: 1 }], list.map((i) => ({ ...i, slipNo: i.slipNo ?? nos.get(i.rowId) ?? null })));
  check(again.size === 0, 'Numbers are never reassigned once given');
  const r = buildSlips({ assignmentDate: T0, locations, units: [{ ...unit, slipNo: 1 }], items: list.map((i) => ({ ...i, slipNo: i.slipNo ?? nos.get(i.rowId) ?? null })), deliveries: [] });
  check(r.slips.every((s) => !s.blocks.some((b) => b.type === 'table' && b.rows.some((x) => x.description === 'Lensmeter'))), 'Not Available item is on no slip');
}

console.log('— Lab Fittings only');
{
  const r = buildSlips({ assignmentDate: T0, locations, units: [], items: [lab('l1', 'Ultrasonic Cleaner', 3, { slipNo: 1 })], deliveries: [] }).slips;
  const p = r.find((s) => s.kind === 'pickup')!;
  check(text(p).includes('Lab Fittings listed below have been COLLECTED') && !/DISMANTLED|INSTALLED/.test(text(p)), 'Lab-only pickup says COLLECTED, never dismantled', text(p));
}

console.log('— Additional Notes and slip titles');
{
  const t = renderSlipText(pickup, 'Base plate cracked before pickup.\nCustomer informed.');
  check(t.includes('ADDITIONAL NOTES\nBase plate cracked before pickup.\nCustomer informed.\n\n\n\n\nFOR TITAN EYE PLUS'), 'Notes are printed just above FOR TITAN EYE PLUS', t.slice(-120));
  check(!renderSlipText(pickup, '   ').includes('ADDITIONAL NOTES'), 'No notes section when notes are empty');
  const html = renderSlipHtml(pickup, '<b>x</b>');
  check(html.includes('&lt;b&gt;x&lt;/b&gt;') && html.trim().endsWith('<p class="sign">FOR TITAN EYE PLUS</p>\n</body></html>'), 'HTML notes are escaped and the slip still ends with FOR TITAN EYE PLUS');
  const inst = buildSlips({ assignmentDate: T0, locations, units: [{ ...unit, slipNo: 1, destinationId: 'P', dismantledAt: null, installedAt: T0 }], items: [], deliveries: [] }).slips[0];
  check(inst.title.startsWith('Installation slip'), 'Installation-only work gives an "Installation slip"', inst.title);
}

console.log('— Missing address');
{
  const r = buildSlips({ ...input, locations: { ...locations, N: { ...N, address: null } } }).slips.find((s) => s.key === 'drop:N')!;
  check(r.warnings.some((w) => w.includes('No address')), 'Warns when a location has no address (never invents one)');
}

// Route stops: titles name the stop and slips follow the route order.
{
  const routed = buildSlips({ ...input, stopNo: { P: 1, M: 2, N: 3 } }).slips;
  check(routed.map((s) => s.key).join() === 'pickup:P,drop:M,drop:N', 'With stops, slips follow the route order', routed.map((s) => s.key));
  check(routed[0].title.includes('Stop 1: Titan Eye+ Rajouri Garden') && routed[2].title.includes('Stop 3: Titan Eye+ Noida'),
    'With stops, each slip title names its stop', routed.map((s) => s.title));
  check(buildSlips(input).slips.every((s) => !s.title.includes('Stop ')), 'Jobs without stops keep the old titles');
}

console.log('— Service Engineer, notes on every slip kind, pickup handover link');
{
  const withEngineer = renderSlipText(pickup, null, 'Ravi Kumar');
  check(withEngineer.endsWith('Service Engineer: Ravi Kumar\n\n\n\n\nFOR TITAN EYE PLUS'), 'The service engineer is printed above FOR TITAN EYE PLUS', withEngineer.slice(-80));
  check(!renderSlipText(pickup, null, '  ').includes('Service Engineer'), 'No engineer line when the name is missing');
  const html = renderSlipHtml(pickup, null, '<Ravi>');
  check(html.includes('Service Engineer: &lt;Ravi&gt;') && html.trim().endsWith('<p class="sign">FOR TITAN EYE PLUS</p>\n</body></html>'), 'HTML engineer name is escaped');
  const inst = buildSlips({ assignmentDate: T0, locations, units: [{ ...unit, slipNo: 1, destinationId: 'P', dismantledAt: null, installedAt: T0 }], items: [], deliveries: [] }).slips[0];
  const kinds = new Set<string>();
  for (const sl of [...slips, inst]) {
    kinds.add(sl.kind);
    const t = renderSlipText(sl, 'Note for this slip', 'Ravi Kumar');
    check(t.includes('ADDITIONAL NOTES\nNote for this slip\nService Engineer: Ravi Kumar\n\n\n\n\nFOR TITAN EYE PLUS'), `${sl.key}: notes and engineer printed`);
    check(!renderSlipText(sl, '').includes('ADDITIONAL NOTES'), `${sl.key}: no notes section when empty`);
  }
  check(['pickup', 'drop', 'service'].every((k) => kinds.has(k)), 'Checked pickup, drop and service slips', [...kinds]);
  check(pickup.handoverId === null, 'Without the handover\'s from-place a pickup slip is not linked');
  const linked = buildSlips({ ...input, deliveries: input.deliveries.map((d) => (d.handoverId === 'h-pick' ? { ...d, fromLocationId: 'P' } : d)) })
    .slips.find((x) => x.kind === 'pickup')!;
  check(linked.handoverId === 'h-pick', 'A pickup slip is linked to the handover that took its items away', linked.handoverId);
  const otherPlace = buildSlips({ ...input, deliveries: input.deliveries.map((d) => (d.handoverId === 'h-pick' ? { ...d, fromLocationId: 'N' } : d)) })
    .slips.find((x) => x.kind === 'pickup')!;
  check(otherPlace.handoverId === null, 'A handover from another place is not linked');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll receiving-slip checks passed');
process.exit(failures ? 1 : 0);
