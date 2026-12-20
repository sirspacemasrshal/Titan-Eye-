// Local (on-device) SQLite schema. There is no sync service: data moves
// between devices as export files. Every table is local-only, so PowerSync
// does not queue writes for upload. uuid / timestamp / enum / array values
// are text, booleans are integers, and PowerSync adds the text `id` column.
import { column, type ColumnsType, Schema, Table } from '@powersync/common';

type TableOptions = NonNullable<ConstructorParameters<typeof Table>[1]>;

/** A table kept only on this device (never queued for upload). */
function local<C extends ColumnsType>(columns: C, options: Omit<TableOptions, 'localOnly'> = {}) {
  return new Table(columns, { ...options, localOnly: true });
}

const t = column.text;
const audit = { created_at: t, updated_at: t, deleted_at: t };

const recent_places = local({ user_id: t, place: t, selected_at: t });

const profiles = local({ role: t, full_name: t, phone: t, ...audit });

const locations = local({
  area: t, district: t, pin_code: t, type: t, name: t, store_code: t, city: t, address: t, contact_name: t, contact_phone: t,
  latitude: column.real, longitude: column.real, place_id: t, coords_source: t, created_by: t, ...audit,
});

// Planned route of a Service Job (planning only; custody follows handovers).
const assignment_stops = local({
  assignment_id: t, seq: column.integer, stop_type: t, location_id: t, address: t,
  latitude: column.real, longitude: column.real, place_id: t, coords_source: t,
  leg_distance_m: column.integer, leg_duration_s: column.integer, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const component_catalog = local({ code: t, name: t, sort_order: column.integer, ...audit });

const equipment_catalog = local({
  code: t, name: t, category: t, sort_order: column.integer, handled_separately: column.integer,
  variant_options: t, paired_with_code: t, notes: t, ...audit,
});

const catalog_accessories = local({
  equipment_catalog_id: t, code: t, name: t, sort_order: column.integer, ...audit,
});

const chair_units = local({
  titan_ref_id: t, unit_type: t, brand: t, brand_other: t, model: t, owner: t,
  registered_location_id: t, notes: t, ...audit,
});

const equipment = local({
  catalog_id: t, variant: t, label: t, owner: t, registered_location_id: t, notes: t, ...audit,
});

const assignments = local({
  store_location_id: t, status: t, service_category: t, scheduled_date: t, notes: t, created_by: t,
  service_engineer_id: t, service_types: t,
  started_by: t, started_at: t, completed_by: t, completed_at: t, ...audit,
});

const assignment_technicians = local({ assignment_id: t, profile_id: t, ...audit }, {
  indexes: { assignment: ['assignment_id'] },
});

const assignment_chair_units = local({
  assignment_id: t, chair_unit_id: t, work: t, handling: t, origin_location_id: t,
  destination_location_id: t, dismantled_at: t, installed_at: t, notes: t, slip_no: column.integer,
  pickup_stop_id: t, drop_stop_id: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const component_checks = local({
  assignment_chair_unit_id: t, component_id: t, phase: t, condition: t, note: t,
  checked_by: t, checked_at: t, ...audit,
}, { indexes: { acu: ['assignment_chair_unit_id'] } });

const assignment_items = local({
  assignment_id: t, equipment_id: t, handling: t, origin_location_id: t, destination_location_id: t,
  instructions: t, condition: t, condition_note: t, dismantled_at: t, installed_at: t,
  slip_no: column.integer, pickup_stop_id: t, drop_stop_id: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const item_accessory_checks = local({
  assignment_item_id: t, accessory_id: t, condition: t, note: t, ...audit,
}, { indexes: { item: ['assignment_item_id'] } });

const handovers = local({
  assignment_id: t, from_location_id: t, to_location_id: t, handed_over_at: t,
  giver_name: t, giver_party: t, giver_profile_id: t, giver_signature_path: t, giver_stamp_path: t,
  receiver_name: t, receiver_party: t, receiver_profile_id: t, receiver_signature_path: t,
  receiver_stamp_path: t, notes: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const handover_lines = local({
  handover_id: t, line_type: t, chair_unit_id: t, component_id: t, equipment_id: t,
  condition: t, note: t, ...audit,
}, { indexes: { handover: ['handover_id'] } });

const photos = local({
  storage_path: t, caption: t, taken_at: t, taken_by: t, component_check_id: t,
  assignment_item_id: t, handover_id: t, ...audit,
});

// Receiving slips (generated PDFs) and their signed/stamped returns.
const service_documents = local({
  assignment_id: t, kind: t, location_id: t, handover_id: t, pdf_path: t, status: t, notes: t,
  generated_by: t, generated_at: t, shared_by: t, shared_at: t, verified_by: t, verified_at: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const signed_copies = local({
  document_id: t, storage_path: t, content_type: t, page_no: column.integer,
  uploaded_by: t, uploaded_at: t, ...audit,
}, { indexes: { document: ['document_id'] } });

// Supporting documents attached to a handover (photos / PDFs, documents bucket).
const handover_documents = local({
  assignment_id: t, handover_id: t, storage_path: t, content_type: t, file_name: t,
  uploaded_by: t, uploaded_at: t, ...audit,
}, { indexes: { handover: ['handover_id'] } });

// Responsible engineer history.
const assignment_engineer_changes = local({
  assignment_id: t, from_engineer_id: t, to_engineer_id: t, changed_by: t, changed_at: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

// Plan changes (written by the rules in rules.ts; travels with exported jobs).
const audit_log = local({
  table_name: t, row_id: t, operation: t, old_data: t, new_data: t, changed_by: t, changed_at: t,
}, { indexes: { row: ['row_id'] } });

// Who uses this device, for the rules' "changed by" columns; never exported.
const app_session = local({ user_id: t, role: t, importing: column.integer });

// What each job looked like when it was last sent or received (id = the
// job's id), for the "not sent yet" / "changed since" labels; never exported.
const job_marks = local({ fingerprint: t, exported_at: t, imported_at: t });

export const AppSchema = new Schema({
  recent_places, profiles, locations, component_catalog, equipment_catalog, catalog_accessories,
  chair_units, equipment, assignments, assignment_technicians, assignment_chair_units,
  component_checks, assignment_items, item_accessory_checks, handovers, handover_lines, photos,
  service_documents, signed_copies, assignment_stops, handover_documents, assignment_engineer_changes,
  audit_log, app_session, job_marks,
});

export type LocalDatabase = (typeof AppSchema)['types'];
export type Row<T extends keyof LocalDatabase> = LocalDatabase[T] & { id: string };
