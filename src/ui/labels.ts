import { colors } from './theme';

export type Condition = 'present' | 'missing' | 'damaged';
export type Handling = 'transport' | 'company_storage' | 'packed_at_store' | 'leave_with_store_staff';
export type Party = 'company' | 'titan_eye' | 'other';

export const conditionOptions: { value: Condition; label: string; color: string }[] = [
  { value: 'present', label: 'Present', color: colors.present },
  { value: 'missing', label: 'Missing', color: colors.missing },
  { value: 'damaged', label: 'Damaged', color: colors.damaged },
];

export const handlingLabel: Record<string, string> = {
  transport: 'Transport to another location',
  company_storage: 'Store at company office',
  packed_at_store: 'Packed at store',
  leave_with_store_staff: 'Leave with store staff',
};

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
  after_dismantling: 'After dismantling',
  before_installation: 'Before installation',
};

export function conditionColor(c: string | null | undefined) {
  return c === 'missing' ? colors.missing : c === 'damaged' ? colors.damaged : c === 'present' ? colors.present : colors.muted;
}
