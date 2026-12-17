-- Review changes, 2026-12-12 (decisions R1, R3).

-- R1: a fourth condition for things a particular unit or store never had
-- (as opposed to 'missing', which means it should be there but is not).
alter type public.item_condition add value if not exists 'not_available';

-- R3: catalog names as the operations team writes them.
update public.equipment_catalog set name = 'Auto Refractometer'
 where code = 'autorefractometer';
update public.equipment_catalog
   set name  = 'Semi-Automatic Lens Edger',
       notes = 'Usually the Visionstar HY-6100: main machine and dedicated stand; blue pipe and blue bucket/reservoir. Pump arrangement needs physical verification.'
 where code = 'semi_auto_lens_edger';
