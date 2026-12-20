-- Local sample data (NOT for production). Catalogs come from migrations.
-- Login (local only): manager@example.com / tech@example.com, password: password123
--
-- Fixed ids so tests and docs can refer to them:
--   users        0000000a-0000-4000-8000-00000000000N
--   locations    0000000b-0000-4000-8000-00000000000N
--   chair units  0000000c-0000-4000-8000-00000000000N
--   equipment    0000000d-0000-4000-8000-0000000000NN
--   assignment   0000000e-0000-4000-8000-000000000001
--   handovers    0000000f-0000-4000-8000-00000000000N

-- ---------------------------------------------------------------------------
-- Users (profiles are created by trigger as technicians)
-- ---------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('password123', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.full_name, 'phone', u.phone),
       now(), now(), '', '', '', ''
from (values
  ('0000000a-0000-4000-8000-000000000001'::uuid, 'manager@example.com', 'Sample Manager',    '+91 90000 00001'),
  ('0000000a-0000-4000-8000-000000000002'::uuid, 'tech@example.com',    'Sample Technician', '+91 90000 00002')
) as u (id, email, full_name, phone);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id in ('0000000a-0000-4000-8000-000000000001', '0000000a-0000-4000-8000-000000000002');

update public.profiles set role = 'admin' where id = '0000000a-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------------------
-- Locations
-- ---------------------------------------------------------------------------
insert into public.locations (id, type, name, store_code, city, address, contact_name, contact_phone) values
  ('0000000b-0000-4000-8000-000000000001', 'company_office',  'Company Office',          null,       'Chennai', 'Sample office address', 'Office Supervisor', '+91 90000 00010'),
  ('0000000b-0000-4000-8000-000000000002', 'company_vehicle', 'Company Vehicle',         null,       null,      null,                    null,                null),
  ('0000000b-0000-4000-8000-000000000003', 'titan_store',     'Titan Eye+ Sample Store A', 'TEP-A01', 'Chennai', 'Sample address A',    'Store A Manager',   '+91 90000 00011'),
  ('0000000b-0000-4000-8000-000000000004', 'titan_store',     'Titan Eye+ Sample Store B', 'TEP-B01', 'Chennai', 'Sample address B',    'Store B Manager',   '+91 90000 00012');

-- ---------------------------------------------------------------------------
-- Chair Units
-- ---------------------------------------------------------------------------
insert into public.chair_units (id, titan_ref_id, unit_type, brand, model, registered_location_id, notes) values
  ('0000000c-0000-4000-8000-000000000001', 'TEP-CU-0001', 'optical', 'apasamy',  'Sample Apasamy model',  '0000000b-0000-4000-8000-000000000003', 'Lightweight, easier to handle.'),
  ('0000000c-0000-4000-8000-000000000002', 'TEP-CU-0002', 'doctor',  'plantech', 'Sample Plantech model', '0000000b-0000-4000-8000-000000000004', 'Heavy; plan extra hands.');

-- ---------------------------------------------------------------------------
-- Equipment at Store A (no serial numbers)
-- ---------------------------------------------------------------------------
insert into public.equipment (id, catalog_id, variant, registered_location_id)
select e.id::uuid, md5('equipment:' || e.code)::uuid, e.variant, '0000000b-0000-4000-8000-000000000003'
from (values
  ('0000000d-0000-4000-8000-000000000001', 'trial_lens_set',        null),
  ('0000000d-0000-4000-8000-000000000002', 'slit_lamp',             null),
  ('0000000d-0000-4000-8000-000000000003', 'autorefractometer',     null),
  ('0000000d-0000-4000-8000-000000000004', 'lensmeter',             null),
  ('0000000d-0000-4000-8000-000000000005', 'vision_chart',          'led'),
  ('0000000d-0000-4000-8000-000000000006', 'phoropter',             null),
  ('0000000d-0000-4000-8000-000000000007', 'junction_box',          null),
  ('0000000d-0000-4000-8000-000000000011', 'pupilometer',           null),
  ('0000000d-0000-4000-8000-000000000012', 'optical_frame_warmer',  null),
  ('0000000d-0000-4000-8000-000000000013', 'ultrasonic_cleaner',    null),
  ('0000000d-0000-4000-8000-000000000014', 'rimless_lens_drilling', null),
  ('0000000d-0000-4000-8000-000000000019', 'semi_auto_lens_edger',  null)
) as e (id, code, variant);

-- ---------------------------------------------------------------------------
-- Scenario 7 assignment (completed):
--   Chair Unit, Slit Lamp and selected Lab Fittings -> Store B;
--   other Optical Items stay at Store A (handed to staff or packed);
--   Rimless Lens Drilling Machine not selected = not involved.
-- ---------------------------------------------------------------------------
insert into public.assignments (id, store_location_id, status, scheduled_date, notes, created_by, started_by, started_at, completed_by, completed_at) values
  ('0000000e-0000-4000-8000-000000000001', '0000000b-0000-4000-8000-000000000003', 'completed', '2026-12-01',
   'Scenario 7 sample: relocate Chair Unit with Slit Lamp and selected Lab Fittings to Store B.',
   '0000000a-0000-4000-8000-000000000001',
   '0000000a-0000-4000-8000-000000000002', '2026-12-01 09:30+05:30',
   '0000000a-0000-4000-8000-000000000002', '2026-12-01 16:00+05:30');

insert into public.assignment_technicians (assignment_id, profile_id) values
  ('0000000e-0000-4000-8000-000000000001', '0000000a-0000-4000-8000-000000000002');

insert into public.assignment_chair_units
  (id, assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id, dismantled_at)
values
  ('00000010-0000-4000-8000-000000000001', '0000000e-0000-4000-8000-000000000001', '0000000c-0000-4000-8000-000000000001',
   'dismantle', 'transport', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000004',
   '2026-12-01 10:00+05:30');

insert into public.component_checks (id, assignment_chair_unit_id, component_id, phase, condition, note, checked_by, checked_at)
select md5('check:' || cc.code)::uuid, '00000010-0000-4000-8000-000000000001', cc.id, 'after_dismantling',
       case cc.code when 'seat_cushion' then 'damaged'::public.item_condition else 'present' end,
       case cc.code when 'seat_cushion' then 'Tear on left side of cushion.' end,
       '0000000a-0000-4000-8000-000000000002', '2026-12-01 10:15+05:30'
from public.component_catalog cc;

insert into public.assignment_items (id, assignment_id, equipment_id, handling, destination_location_id, condition, condition_note)
select ('00000011-0000-4000-8000-0000000000' || right(i.eq, 2))::uuid, '0000000e-0000-4000-8000-000000000001',
       ('0000000d-0000-4000-8000-0000000000' || i.eq)::uuid, i.handling::public.handling_option, i.dest::uuid,
       i.cond::public.item_condition, i.note
from (values
  -- transported to Store B
  ('02', 'transport',              '0000000b-0000-4000-8000-000000000004', 'present', null),
  ('11', 'transport',              '0000000b-0000-4000-8000-000000000004', 'present', null),
  ('12', 'transport',              '0000000b-0000-4000-8000-000000000004', 'present', null),
  ('13', 'transport',              '0000000b-0000-4000-8000-000000000004', 'present', null),
  ('19', 'transport',              '0000000b-0000-4000-8000-000000000004', 'present', 'Pump arrangement still to be verified.'),
  -- other Optical Items stay at Store A
  ('01', 'leave_with_store_staff', '0000000b-0000-4000-8000-000000000003', 'present', null),
  ('04', 'leave_with_store_staff', '0000000b-0000-4000-8000-000000000003', 'present', null),
  ('03', 'packed_at_store',        '0000000b-0000-4000-8000-000000000003', 'present', null),
  ('05', 'packed_at_store',        '0000000b-0000-4000-8000-000000000003', 'present', null),
  ('06', 'packed_at_store',        '0000000b-0000-4000-8000-000000000003', 'present', null),
  ('07', 'packed_at_store',        '0000000b-0000-4000-8000-000000000003', 'present', 'Packed with Phoropter.')
) as i (eq, handling, dest, cond, note);

insert into public.item_accessory_checks (assignment_item_id, accessory_id, condition)
select '00000011-0000-4000-8000-000000000019', ca.id, 'present'
from public.catalog_accessories ca
where ca.equipment_catalog_id = md5('equipment:semi_auto_lens_edger')::uuid;

-- Handovers: pickup at Store A -> leave items with Store A staff -> deliver to Store B
insert into public.handovers (
  id, assignment_id, from_location_id, to_location_id, handed_over_at,
  giver_name, giver_party, giver_profile_id, giver_signature_path, giver_stamp_path,
  receiver_name, receiver_party, receiver_profile_id, receiver_signature_path, receiver_stamp_path, notes
) values
  ('0000000f-0000-4000-8000-000000000001', '0000000e-0000-4000-8000-000000000001',
   '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000002', '2026-12-01 11:00+05:30',
   'Store A Manager', 'titan_eye', null, 'h1/giver.png', 'h1/stamp.jpg',
   'Sample Technician', 'company', '0000000a-0000-4000-8000-000000000002', 'h1/receiver.png', null,
   'Collected for transport to Store B.'),
  ('0000000f-0000-4000-8000-000000000002', '0000000e-0000-4000-8000-000000000001',
   '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003', '2026-12-01 11:15+05:30',
   'Sample Technician', 'company', '0000000a-0000-4000-8000-000000000002', 'h2/giver.png', null,
   'Store A Manager', 'titan_eye', null, 'h2/receiver.png', 'h2/stamp.jpg',
   'Trial Lens Set and Lensmeter left with Store A staff.'),
  ('0000000f-0000-4000-8000-000000000003', '0000000e-0000-4000-8000-000000000001',
   '0000000b-0000-4000-8000-000000000002', '0000000b-0000-4000-8000-000000000004', '2026-12-01 15:30+05:30',
   'Sample Technician', 'company', '0000000a-0000-4000-8000-000000000002', 'h3/giver.png', null,
   'Store B Manager', 'titan_eye', null, 'h3/receiver.png', 'h3/stamp.jpg',
   'Delivered to Store B.');

insert into public.handover_lines (handover_id, line_type, chair_unit_id, component_id, equipment_id, condition, note)
select h.id::uuid, 'chair_unit'::public.handover_line_type, '0000000c-0000-4000-8000-000000000001'::uuid, null::uuid, null::uuid, 'present'::public.item_condition, null
from (values ('0000000f-0000-4000-8000-000000000001'), ('0000000f-0000-4000-8000-000000000003')) as h (id)
union all
select h.id::uuid, 'component', '0000000c-0000-4000-8000-000000000001', md5('component:seat_cushion')::uuid, null, 'damaged',
       'Tear on left side of cushion.'
from (values ('0000000f-0000-4000-8000-000000000001'), ('0000000f-0000-4000-8000-000000000003')) as h (id)
union all
select h.id::uuid, 'equipment', null, null, ('0000000d-0000-4000-8000-0000000000' || eq)::uuid, 'present', null
from (values ('0000000f-0000-4000-8000-000000000001'), ('0000000f-0000-4000-8000-000000000003')) as h (id),
     (values ('02'), ('11'), ('12'), ('13'), ('19')) as e (eq)
union all
select '0000000f-0000-4000-8000-000000000002'::uuid, 'equipment', null, null, ('0000000d-0000-4000-8000-0000000000' || eq)::uuid, 'present', null
from (values ('01'), ('04')) as e (eq);

insert into public.photos (storage_path, caption, taken_by, component_check_id, handover_id) values
  ('a1/seat-cushion-tear.jpg', 'Seat cushion tear after dismantling', '0000000a-0000-4000-8000-000000000002',
   md5('check:seat_cushion')::uuid, null),
  ('a1/delivery-store-b.jpg', 'Items delivered at Store B', '0000000a-0000-4000-8000-000000000002',
   null, '0000000f-0000-4000-8000-000000000003');

-- ---------------------------------------------------------------------------
-- Draft job for trying the technician app (Scenario 5):
--   Plantech unit dismantled at Store B and installed at Store A, with
--   selected equipment; Projector Vision Chart to company storage;
--   Ultrasonic Cleaner left with Store B staff.
-- ---------------------------------------------------------------------------
insert into public.equipment (id, catalog_id, variant, registered_location_id)
select e.id::uuid, md5('equipment:' || e.code)::uuid, e.variant, '0000000b-0000-4000-8000-000000000004'
from (values
  ('0000000d-0000-4000-8000-0000000000b1', 'slit_lamp',            null),
  ('0000000d-0000-4000-8000-0000000000b2', 'vision_chart',         'projector'),
  ('0000000d-0000-4000-8000-0000000000b3', 'phoropter',            null),
  ('0000000d-0000-4000-8000-0000000000b4', 'junction_box',         null),
  ('0000000d-0000-4000-8000-0000000000b5', 'semi_auto_lens_edger', null),
  ('0000000d-0000-4000-8000-0000000000b6', 'ultrasonic_cleaner',   null)
) as e (id, code, variant);

insert into public.assignments (id, store_location_id, status, scheduled_date, notes, created_by) values
  ('0000000e-0000-4000-8000-000000000002', '0000000b-0000-4000-8000-000000000004', 'draft', '2026-12-12',
   'Scenario 5 sample: move the Plantech Doctor Unit from Store B and install it at Store A. Heavy unit — two people.',
   '0000000a-0000-4000-8000-000000000001');

insert into public.assignment_technicians (assignment_id, profile_id) values
  ('0000000e-0000-4000-8000-000000000002', '0000000a-0000-4000-8000-000000000002');

insert into public.assignment_chair_units (id, assignment_id, chair_unit_id, work, origin_location_id, destination_location_id) values
  ('00000010-0000-4000-8000-000000000002', '0000000e-0000-4000-8000-000000000002', '0000000c-0000-4000-8000-000000000002',
   'both', '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000003');

insert into public.assignment_items (id, assignment_id, equipment_id, handling, destination_location_id, instructions)
select ('00000011-0000-4000-8000-0000000000' || i.eq)::uuid, '0000000e-0000-4000-8000-000000000002',
       ('0000000d-0000-4000-8000-0000000000' || i.eq)::uuid, i.handling::public.handling_option, i.dest::uuid, i.instructions
from (values
  ('b1', 'transport',              '0000000b-0000-4000-8000-000000000003', null),
  ('b3', 'transport',              '0000000b-0000-4000-8000-000000000003', null),
  ('b4', 'transport',              '0000000b-0000-4000-8000-000000000003', 'Goes with the Phoropter.'),
  ('b2', 'company_storage',        '0000000b-0000-4000-8000-000000000001', 'Store A uses an LED chart; keep this one at the office.'),
  ('b5', 'transport',              '0000000b-0000-4000-8000-000000000003', 'Check the blue pipe and bucket are packed.'),
  ('b6', 'leave_with_store_staff', '0000000b-0000-4000-8000-000000000004', null)
) as i (eq, handling, dest, instructions);

-- Responsible service engineer (2026-12-16). The trigger keeps them on the team.
update public.assignments set service_engineer_id = '0000000a-0000-4000-8000-000000000002'
where id in ('0000000e-0000-4000-8000-000000000001', '0000000e-0000-4000-8000-000000000002');

-- Seed runs after the route backfill migration. Give both fixture units
-- the same pickup and drop links generated for upgraded installations.
insert into public.assignment_stops (assignment_id, seq, stop_type, location_id)
select u.assignment_id, p.seq, p.kind::public.stop_type, p.loc
from public.assignment_chair_units u
cross join lateral (values (1,'pickup',u.origin_location_id),(2,'drop',u.destination_location_id)) p(seq,kind,loc)
where u.id in ('00000010-0000-4000-8000-000000000001','00000010-0000-4000-8000-000000000002');
update public.assignment_chair_units u
set pickup_stop_id=p.id,drop_stop_id=d.id
from public.assignment_stops p, public.assignment_stops d
where p.assignment_id=u.assignment_id and d.assignment_id=u.assignment_id and p.seq=1 and d.seq=2
  and u.id in ('00000010-0000-4000-8000-000000000001','00000010-0000-4000-8000-000000000002');
