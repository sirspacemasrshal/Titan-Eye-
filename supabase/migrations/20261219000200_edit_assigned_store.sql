-- Assigned Store follows the same plan permissions as service_types and notes.
-- assignments_guard_technician and the existing RLS policies still enforce them.
drop trigger assignments_store_fixed_after_start on public.assignments;
drop function public.assignments_store_fixed_after_start();
