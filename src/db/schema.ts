// Local (on-phone) SQLite schema, mirroring the synced Postgres tables.
// PowerSync stores uuid / timestamptz / enum / arrays as text, booleans as
// integer, and adds the text `id` column itself.
import { column, Schema, Table } from '@powersync/common';

const t = column.text;
const audit = { created_at: t, updated_at: t, deleted_at: t };

const profiles = new Table({ role: t, full_name: t, phone: t, ...audit });

const locations = new Table({
  type: t, name: t, store_code: t, city: t, address: t, contact_name: t, contact_phone: t, ...audit,
});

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
  store_location_id: t, status: t, scheduled_date: t, notes: t, created_by: t,
  started_by: t, started_at: t, completed_by: t, completed_at: t, ...audit,
});

const assignment_technicians = new Table({ assignment_id: t, profile_id: t, ...audit }, {
  indexes: { assignment: ['assignment_id'] },
});

const assignment_chair_units = new Table({
  assignment_id: t, chair_unit_id: t, work: t, handling: t, origin_location_id: t,
  destination_location_id: t, dismantled_at: t, installed_at: t, notes: t, ...audit,
}, { indexes: { assignment: ['assignment_id'] } });

const component_checks = new Table({
  assignment_chair_unit_id: t, component_id: t, phase: t, condition: t, note: t,
  checked_by: t, checked_at: t, ...audit,
}, { indexes: { acu: ['assignment_chair_unit_id'] } });

const assignment_items = new Table({
  assignment_id: t, equipment_id: t, handling: t, destination_location_id: t,
  instructions: t, condition: t, condition_note: t, ...audit,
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
  profiles, locations, component_catalog, equipment_catalog, catalog_accessories,
  chair_units, equipment, assignments, assignment_technicians, assignment_chair_units,
  component_checks, assignment_items, item_accessory_checks, handovers, handover_lines, photos,
  pending_files, upload_errors,
});

export type LocalDatabase = (typeof AppSchema)['types'];
export type Row<T extends keyof LocalDatabase> = LocalDatabase[T] & { id: string };
