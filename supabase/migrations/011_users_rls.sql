-- 011_users_rls.sql
-- Lock down public.users.
-- Migration 006 enabled RLS on every user-facing table except `users`, which left
-- every row (emails, roles) readable and writable by any client holding the anon key.
-- That allowed self-promotion to role = 'admin'.

ALTER TABLE users ENABLE ROW LEVEL SECURITY;

-- Read: your own row, or any row if you are an admin
DROP POLICY IF EXISTS "users_select_own_or_admin" ON users;
CREATE POLICY "users_select_own_or_admin" ON users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- Insert: only your own row, and only as a tenant (used by /auth/callback)
DROP POLICY IF EXISTS "users_insert_own_as_tenant" ON users;
CREATE POLICY "users_insert_own_as_tenant" ON users
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid() AND role = 'tenant');

-- Update: your own row, or any row if you are an admin
DROP POLICY IF EXISTS "users_update_own_or_admin" ON users;
CREATE POLICY "users_update_own_or_admin" ON users
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- Delete: admins only (account rows are normally removed via auth.users cascade)
DROP POLICY IF EXISTS "users_delete_admin_only" ON users;
CREATE POLICY "users_delete_admin_only" ON users
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- RLS cannot restrict individual columns, so a trigger stops non-admins from
-- changing their own role or active flag. Requests with no auth.uid()
-- (service role, SQL editor) are allowed so admins can be granted from the dashboard.
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Only admins can change a user role';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Only admins can change account status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_user_privileged_columns ON users;
CREATE TRIGGER protect_user_privileged_columns
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_privileged_columns();
