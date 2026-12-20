// Live queries against the local database. They re-run automatically when the
// underlying tables change (local edits or synced changes).
import { useQuery } from '@powersync/react';

export type JobRow = {
  id: string; status: string; service_category: string | null; service_types: string | null;
  scheduled_date: string | null; notes: string | null;
  store_id: string; store_name: string; store_code: string | null; city: string | null;
};

const jobSelect = `
  SELECT a.id, a.status, a.service_category, a.service_types, a.scheduled_date, a.notes,
         l.id AS store_id, l.name AS store_name, l.store_code, l.city
  FROM assignments a JOIN locations l ON l.id = a.store_location_id`;

export function useMyJobs(userId: string | null) {
  return useQuery<JobRow>(
    `${jobSelect}
     WHERE a.deleted_at IS NULL
       AND (a.service_engineer_id = ?
            OR a.id IN (SELECT assignment_id FROM assignment_technicians WHERE profile_id = ? AND deleted_at IS NULL))
     ORDER BY CASE a.status WHEN 'in_progress' THEN 0 WHEN 'draft' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,
              a.scheduled_date`,
    [userId, userId],
  );
}

export function useJob(id: string) {
  const { data, isLoading } = useQuery<JobRow>(`${jobSelect} WHERE a.id = ?`, [id]);
  return { job: data[0] as JobRow | undefined, isLoading };
}

export type JobChairUnitRow = {
  id: string; chair_unit_id: string; work: string; handling: string | null;
  dismantled_at: string | null; installed_at: string | null; notes: string | null;
  titan_ref_id: string; unit_type: string; brand: string; brand_other: string | null; model: string | null;
  origin_id: string; origin_name: string; destination_id: string; destination_name: string;
};

export function useJobChairUnits(jobId: string) {
  return useQuery<JobChairUnitRow>(
    `SELECT acu.id, acu.chair_unit_id, acu.work, acu.handling, acu.dismantled_at, acu.installed_at, acu.notes,
            cu.titan_ref_id, cu.unit_type, cu.brand, cu.brand_other, cu.model,
            o.id AS origin_id, o.name AS origin_name, d.id AS destination_id, d.name AS destination_name
     FROM assignment_chair_units acu
     JOIN chair_units cu ON cu.id = acu.chair_unit_id
     JOIN locations o ON o.id = acu.origin_location_id
     JOIN locations d ON d.id = acu.destination_location_id
     WHERE acu.assignment_id = ? AND acu.deleted_at IS NULL
     ORDER BY cu.titan_ref_id`,
    [jobId],
  );
}

export type JobItemRow = {
  id: string; equipment_id: string; handling: string; instructions: string | null;
  dismantled_at: string | null; installed_at: string | null; origin_id: string | null;
  condition: string | null; condition_note: string | null;
  name: string; code: string; category: string; variant: string | null; label: string | null;
  paired_with_code: string | null; catalog_id: string;
  destination_id: string; destination_name: string;
};

const itemSelect = `
  SELECT ai.id, ai.equipment_id, ai.handling, ai.instructions, ai.condition, ai.condition_note,
         ai.dismantled_at, ai.installed_at, ai.origin_location_id AS origin_id,
         ec.name, ec.code, ec.category, e.variant, e.label, ec.paired_with_code, ec.id AS catalog_id,
         d.id AS destination_id, d.name AS destination_name
  FROM assignment_items ai
  JOIN equipment e ON e.id = ai.equipment_id
  JOIN equipment_catalog ec ON ec.id = e.catalog_id
  JOIN locations d ON d.id = ai.destination_location_id`;

export function useJobItems(jobId: string, category?: string) {
  return useQuery<JobItemRow>(
    `${itemSelect}
     WHERE ai.assignment_id = ? AND ai.deleted_at IS NULL ${category ? 'AND ec.category = ?' : ''}
     ORDER BY ec.category DESC, ec.sort_order`,
    category ? [jobId, category] : [jobId],
  );
}

export type ComponentCheckRow = {
  component_id: string; name: string; sort_order: number;
  check_id: string | null; condition: string | null; note: string | null;
};

export function useComponentChecklist(acuId: string, phase: string) {
  return useQuery<ComponentCheckRow>(
    `SELECT c.id AS component_id, c.name, c.sort_order,
            cc.id AS check_id, cc.condition, cc.note
     FROM component_catalog c
     LEFT JOIN component_checks cc
       ON cc.component_id = c.id AND cc.assignment_chair_unit_id = ? AND cc.phase = ? AND cc.deleted_at IS NULL
     WHERE c.deleted_at IS NULL
     ORDER BY c.sort_order`,
    [acuId, phase],
  );
}

export type AccessoryRow = { accessory_id: string; name: string; check_id: string | null; condition: string | null };

export function useAccessoryChecks(itemId: string, catalogId: string) {
  return useQuery<AccessoryRow>(
    `SELECT ca.id AS accessory_id, ca.name, iac.id AS check_id, iac.condition
     FROM catalog_accessories ca
     LEFT JOIN item_accessory_checks iac
       ON iac.accessory_id = ca.id AND iac.assignment_item_id = ? AND iac.deleted_at IS NULL
     WHERE ca.equipment_catalog_id = ? AND ca.deleted_at IS NULL
     ORDER BY ca.sort_order`,
    [itemId, catalogId],
  );
}

export type HandoverRow = {
  id: string; handed_over_at: string; giver_name: string; giver_party: string;
  receiver_name: string; receiver_party: string; notes: string | null;
  giver_signature_path: string | null; receiver_signature_path: string | null;
  giver_stamp_path: string | null; receiver_stamp_path: string | null;
  from_name: string; to_name: string; line_count: number;
};

export function useHandovers(jobId: string) {
  return useQuery<HandoverRow>(
    `SELECT h.id, h.handed_over_at, h.giver_name, h.giver_party, h.receiver_name, h.receiver_party, h.notes,
            h.giver_signature_path, h.receiver_signature_path, h.giver_stamp_path, h.receiver_stamp_path,
            f.name AS from_name, t.name AS to_name,
            (SELECT count(*) FROM handover_lines hl WHERE hl.handover_id = h.id AND hl.deleted_at IS NULL) AS line_count
     FROM handovers h
     JOIN locations f ON f.id = h.from_location_id
     JOIN locations t ON t.id = h.to_location_id
     WHERE h.assignment_id = ? AND h.deleted_at IS NULL
     ORDER BY h.handed_over_at`,
    [jobId],
  );
}

export type LocationRow = { id: string; type: string; name: string; contact_name: string | null };

export function useLocations() {
  return useQuery<LocationRow>(
    `SELECT id, type, name, contact_name FROM locations WHERE deleted_at IS NULL
     ORDER BY CASE type WHEN 'titan_store' THEN 0 WHEN 'company_vehicle' THEN 1 WHEN 'company_office' THEN 2 ELSE 3 END, name`,
  );
}

export type DeliveryRow = { line_type: string; asset_id: string; to_location_id: string };

/** Custody-moving handover lines of a job: what has been handed over where. */
export function useDeliveries(jobId: string) {
  return useQuery<DeliveryRow>(
    `SELECT hl.line_type, COALESCE(hl.chair_unit_id, hl.equipment_id) AS asset_id, h.to_location_id
     FROM handover_lines hl JOIN handovers h ON h.id = hl.handover_id
     WHERE h.assignment_id = ? AND h.deleted_at IS NULL AND hl.deleted_at IS NULL
       AND hl.line_type IN ('chair_unit', 'equipment')`,
    [jobId],
  );
}

/**
 * Based on the selected operation order, explain why an
 * installation step is not possible yet, or null when it is.
 */
export function installBlocker(opts: {
  transportFirst?: boolean;
  needsDismantling: boolean; dismantledAt: string | null;
  originId: string | null; destinationId: string; assetId: string; deliveries: DeliveryRow[];
}): string | null {
  if (opts.needsDismantling && !opts.dismantledAt) return 'Dismantling must be recorded first.';
  if (opts.transportFirst !== false && opts.originId && opts.originId !== opts.destinationId
      && !opts.deliveries.some((d) => d.asset_id === opts.assetId && d.to_location_id === opts.destinationId)) {
    return 'Transportation must be completed first: record the handover at the destination.';
  }
  return null;
}
