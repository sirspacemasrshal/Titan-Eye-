import { colors } from './theme';

export type Condition = 'present' | 'damaged' | 'not_available' | 'missing';
export type Handling = 'transport' | 'company_storage' | 'packed_at_store' | 'leave_with_store_staff' | 'install';
export type Party = 'company' | 'titan_eye' | 'other';

// The three checklist options (review R7). 'missing' is no longer offered;
// it is kept only so older records still display.
export const conditionOptions: { value: Condition; label: string; color: string }[] = [
  { value: 'present', label: 'Available', color: colors.present },
  { value: 'not_available', label: 'Not Available', color: colors.notAvailable },
  { value: 'damaged', label: 'Repaired/Damaged', color: colors.damaged },
];

export const conditionLabel: Record<string, string> = {
  ...Object.fromEntries(conditionOptions.map((o) => [o.value, o.label])),
  missing: 'Missing',
};

export const handlingLabel: Record<string, string> = {
  transport: 'Transport to another location',
  company_storage: 'Store at company office',
  packed_at_store: 'Packed at store',
  leave_with_store_staff: 'Leave with store staff',
  install: 'Install at this store',
};

export type ServiceCategory =
  | 'installation' | 'dismantle' | 'installation_and_dismantle'
  | 'dismantle_and_transport' | 'dismantle_transport_installation' | 'transport_and_installation';

export const serviceCategoryOptions: { value: ServiceCategory; label: string }[] = [
  { value: 'installation', label: 'Installation' },
  { value: 'dismantle', label: 'Dismantle' },
  { value: 'installation_and_dismantle', label: 'Installation & Dismantle' },
  { value: 'dismantle_and_transport', label: 'Dismantle & Transport' },
  { value: 'dismantle_transport_installation', label: 'Dismantle, Transport & Installation' },
  { value: 'transport_and_installation', label: 'Transport & Installation' },
];

export const serviceCategoryLabel: Record<string, string> = Object.fromEntries(serviceCategoryOptions.map((o) => [o.value, o.label]));

export const workLabel: Record<string, string> = {
  install: 'Installation',
  dismantle: 'Dismantling',
  both: 'Dismantle & install',
};

export const statusLabel: Record<string, string> = {
  draft: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const partyLabel: Record<string, string> = {
  company: 'Our staff',
  titan_eye: 'Titan Eye+ staff',
  other: 'Other',
};

export const phaseLabel: Record<string, string> = {
  after_dismantling: 'Dismantle',
  before_installation: 'Installation',
};

export function conditionColor(c: string | null | undefined) {
  return c === 'missing' ? colors.missing : conditionOptions.find((o) => o.value === c)?.color ?? colors.muted;
}

export const documentStatusLabel: Record<string, string> = {
  generated: 'Generated — not yet shared',
  shared: 'Shared — awaiting signed copy',
  signed_copy_uploaded: 'Signed copy added',
  verified: 'Verified by office',
};

export const documentKindLabel: Record<string, string> = {
  pickup: 'Pickup slip',
  drop: 'Drop slip',
  service: 'Service slip',
};

// Service Job categories (2026-12-16). Always shown and carried out in this order.
export type ServiceType = 'dismantling' | 'transportation' | 'installation';
export const serviceTypeOrder: ServiceType[] = ['dismantling', 'transportation', 'installation'];
export const serviceTypeLabel: Record<string, string> = {
  dismantling: 'Dismantle',
  transportation: 'Transport',
  installation: 'Installation',
};

/** service_types arrives as JSON ("[...]") from sync or as a Postgres literal ("{...}") from local writes. */
export function parseServiceTypes(v: string | string[] | null | undefined): ServiceType[] {
  if (!v) return [];
  let list: string[];
  if (Array.isArray(v)) list = v;
  else {
    try { list = JSON.parse(v); } catch { list = v.replace(/[{}"]/g, '').split(',').filter(Boolean); }
  }
  return [...new Set(list)].filter((t): t is ServiceType => serviceTypeOrder.includes(t as ServiceType));
}

/** Postgres array literal for writing service_types from the phone. */
export const serviceTypesLiteral = (types: ServiceType[]) => `{${parseServiceTypes(types).join(',')}}`;

export const serviceTypesText = (types: ServiceType[]) => types.map((t) => serviceTypeLabel[t]).join(' → ');

/** Short form of a profile id shown as the engineer's ID (profiles have no staff code). */
export const shortId = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();

export function toggleService(types: ServiceType[], t: ServiceType) {
  return types.includes(t) ? types.filter(x => x !== t) : [...types,t];
}
export function operationButtons(types: ServiceType[]) {
  return [...types, ...serviceTypeOrder.filter(t => !types.includes(t))];
}
export function precedes(types: ServiceType[], a: ServiceType, b: ServiceType) {
  if (!types.includes(a) || !types.includes(b)) return serviceTypeOrder.indexOf(a) < serviceTypeOrder.indexOf(b);
  return types.indexOf(a) < types.indexOf(b);
}
