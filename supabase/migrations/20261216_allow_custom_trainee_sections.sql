-- Keep the registered section lock while allowing user-entered section names.
ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS trainee_section_abc;
