// Local (on-phone) SQLite schema, mirroring the synced Postgres tables.
// PowerSync stores uuid / timestamptz / enum / arrays as text, booleans as
// integer, and adds the text `id` column itself.
import { column, Schema, Table } from '@powersync/common';

const t = column.text;
const audit = { created_at: t, updated_at: t, deleted_at: t };

const recent_places = new Table({ user_id: t, place: t, selected_at: t });

const profiles = new Table({ role: t, full_name: t, phone: t, ...audit });

const locations = new Table({
  area: t, district: t, pin_code: t, type: t, name: t, store_code: t, city: t, address: t, contact_name: t, contact_phone: t,
  latitude: column.real, longitude: column.real, place_id: t, coords_source: t, created_by: t, ...audit,
});

// Planned route of a Service Job (planning only; custody follows handovers).
const assignment_stops = new Table({
  assignment_id: t, seq: column.integer, stop_type: t, location_id: t, address: t,
  latitude: column.real, longitude: column.real, place_id: t, coords_source: t,
  leg_distance_m: column.integer, leg_duration_s: column.integer, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const component_catalog = new Table({ code: t, name: t, sort_order: column.integer, ...audit });

const equipment_catalog = new Table({
  code: t, name: t, category: t, sort_order: column.integer, handled_separately: column.integer,
  variant_options: t, paired_with_code: t, notes: t, ...audit,
});

const catalog_accessories = new Table({
  equipment_catalog_id: t, code: t, name: t, sort_order: column.integer, ...audit,
});

const chair_units = new Table({
  titan_ref_id: t, unit_type: t, brand: t, brand_other: t, model: t, owner: t,
  registered_location_id: t, notes: t, ...audit,
});

const equipment = new Table({
  catalog_id: t, variant: t, label: t, owner: t, registered_location_id: t, notes: t, ...audit,
});

const assignments = new Table({
  store_location_id: t, status: t, service_category: t, scheduled_date: t, notes: t, created_by: t,
  service_engineer_id: t, service_types: t,
  started_by: t, started_at: t, completed_by: t, completed_at: t, ...audit,
});

const assignment_technicians = new Table({ assignment_id: t, profile_id: t, ...audit }, {
  indexes: { assignment: ['assignment_id'] },
});

const assignment_chair_units = new Table({
  assignment_id: t, chair_unit_id: t, work: t, handling: t, origin_location_id: t,
  destination_location_id: t, dismantled_at: t, installed_at: t, notes: t, slip_no: column.integer,
  pickup_stop_id: t, drop_stop_id: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const component_checks = new Table({
  assignment_chair_unit_id: t, component_id: t, phase: t, condition: t, note: t,
  checked_by: t, checked_at: t, ...audit,
}, { indexes: { acu: ['assignment_chair_unit_id'] } });

const assignment_items = new Table({
  assignment_id: t, equipment_id: t, handling: t, origin_location_id: t, destination_location_id: t,
  instructions: t, condition: t, condition_note: t, dismantled_at: t, installed_at: t,
  slip_no: column.integer, pickup_stop_id: t, drop_stop_id: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const item_accessory_checks = new Table({
  assignment_item_id: t, accessory_id: t, condition: t, note: t, ...audit,
}, { indexes: { item: ['assignment_item_id'] } });

const handovers = new Table({
  assignment_id: t, from_location_id: t, to_location_id: t, handed_over_at: t,
  giver_name: t, giver_party: t, giver_profile_id: t, giver_signature_path: t, giver_stamp_path: t,
  receiver_name: t, receiver_party: t, receiver_profile_id: t, receiver_signature_path: t,
  receiver_stamp_path: t, notes: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const handover_lines = new Table({
  handover_id: t, line_type: t, chair_unit_id: t, component_id: t, equipment_id: t,
  condition: t, note: t, ...audit,
}, { indexes: { handover: ['handover_id'] } });

const photos = new Table({
  storage_path: t, caption: t, taken_at: t, taken_by: t, component_check_id: t,
  assignment_item_id: t, handover_id: t, ...audit,
});

// Receiving slips (generated PDFs) and their signed/stamped returns.
const service_documents = new Table({
  assignment_id: t, kind: t, location_id: t, handover_id: t, pdf_path: t, status: t, notes: t,
  generated_by: t, generated_at: t, shared_by: t, shared_at: t, verified_by: t, verified_at: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const signed_copies = new Table({
  document_id: t, storage_path: t, content_type: t, page_no: column.integer,
  uploaded_by: t, uploaded_at: t, ...audit,
}, { indexes: { document: ['document_id'] } });

// Supporting documents attached to a handover (photos / PDFs, documents bucket).
const handover_documents = new Table({
  assignment_id: t, handover_id: t, storage_path: t, content_type: t, file_name: t,
  uploaded_by: t, uploaded_at: t, ...audit,
}, { indexes: { handover: ['handover_id'] } });

// Responsible engineer history (written by the server).
const assignment_engineer_changes = new Table({
  assignment_id: t, from_engineer_id: t, to_engineer_id: t, changed_by: t, changed_at: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

// ---- Local-only tables (never synced) ----

// Files (photos, signatures, stamps) waiting to be uploaded to Storage.
const pending_files = new Table({
  bucket: t, path: t, local_uri: t, content_type: t, attempts: column.integer,
  last_error: t, created_at: t,
}, { localOnly: true });

// Changes the server rejected (e.g. job already completed). Kept, never
// silently dropped, so the technician / office can see what was lost.
const upload_errors = new Table({
  table_name: t, op: t, row_id: t, data: t, message: t, created_at: t,
}, { localOnly: true });

export const AppSchema = new Schema({
  recent_places, profiles, locations, component_catalog, equipment_catalog, catalog_accessories,
  chair_units, equipment, assignments, assignment_technicians, assignment_chair_units,
  component_checks, assignment_items, item_accessory_checks, handovers, handover_lines, photos,
  service_documents, signed_copies, assignment_stops, handover_documents, assignment_engineer_changes, pending_files, upload_errors,
});

export type LocalDatabase = (typeof AppSchema)['types'];
export type Row<T extends keyof LocalDatabase> = LocalDatabase[T] & { id: string };
