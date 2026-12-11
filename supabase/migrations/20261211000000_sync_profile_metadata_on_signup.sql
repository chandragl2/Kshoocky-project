BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_full_name text;
  v_phone_number text;
BEGIN
  v_full_name := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), '');
  v_phone_number := COALESCE(
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone_number'), ''),
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), '')
  );

  INSERT INTO public.profiles (id, full_name, phone_number, role)
  VALUES (NEW.id, v_full_name, v_phone_number, 'customer')
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = COALESCE(NULLIF(pg_catalog.btrim(public.profiles.full_name), ''), EXCLUDED.full_name),
    phone_number = COALESCE(NULLIF(pg_catalog.btrim(public.profiles.phone_number), ''), EXCLUDED.phone_number),
    updated_at = pg_catalog.now();

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

COMMIT;
