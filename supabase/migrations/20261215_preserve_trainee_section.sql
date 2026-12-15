-- Preserve the registered section on direct profile writes, including JSON replacements.
CREATE OR REPLACE FUNCTION public.preserve_trainee_section()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NULLIF(btrim(OLD.registration_location ->> 'section'), '') IS NOT NULL
     AND (NEW.registration_location ->> 'section') IS DISTINCT FROM (OLD.registration_location ->> 'section')
     AND NOT coalesce(public.is_instructor(), false) THEN
    NEW.registration_location := jsonb_set(
      coalesce(NEW.registration_location, '{}'::jsonb),
      '{section}', OLD.registration_location -> 'section'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS preserve_trainee_section ON public.employees;
CREATE TRIGGER preserve_trainee_section
BEFORE UPDATE OF registration_location ON public.employees
FOR EACH ROW EXECUTE FUNCTION public.preserve_trainee_section();
