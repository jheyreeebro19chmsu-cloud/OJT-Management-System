BEGIN;
SET LOCAL lock_timeout = '5s';

-- Shuffle trainees within each course and keep group sizes within one of each other.
WITH shuffled AS (
  SELECT id, row_number() OVER (PARTITION BY course ORDER BY random(), id) AS n
  FROM public.employees
  WHERE position = 'OJT Trainee'
    AND nullif(btrim(registration_location ->> 'section'), '') IS NULL
)
UPDATE public.employees AS e
SET registration_location = jsonb_set(
  coalesce(nullif(e.registration_location, 'null'::jsonb), '{}'::jsonb),
  '{section}', to_jsonb(substr('ABC', 1 + ((s.n - 1) % 3)::int, 1))
)
FROM shuffled AS s
WHERE e.id = s.id AND e.position = 'OJT Trainee'
  AND nullif(btrim(e.registration_location ->> 'section'), '') IS NULL;

COMMIT;
