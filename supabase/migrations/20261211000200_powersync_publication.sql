-- PowerSync replicates these tables to devices (decision P1). The publication
-- must be named "powersync". Tables are listed explicitly (not FOR ALL TABLES)
-- so audit_log and any future server-only tables are never sent to phones.
-- Adding a synced table later = alter publication powersync add table ...

create publication powersync for table
  public.profiles,
  public.locations,
  public.component_catalog,
  public.equipment_catalog,
  public.catalog_accessories,
  public.chair_units,
  public.equipment,
  public.assignments,
  public.assignment_technicians,
  public.assignment_chair_units,
  public.component_checks,
  public.assignment_items,
  public.item_accessory_checks,
  public.handovers,
  public.handover_lines,
  public.photos;
