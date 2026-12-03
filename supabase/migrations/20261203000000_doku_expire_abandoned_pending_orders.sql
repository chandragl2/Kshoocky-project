BEGIN;

CREATE OR REPLACE FUNCTION public.doku_expire_abandoned_pending_orders(
  p_grace_minutes integer DEFAULT 60
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $doku_expire_abandoned_pending_orders$
DECLARE
  v_order record;
  v_expired_count integer := 0;
BEGIN
  IF p_grace_minutes IS NULL OR p_grace_minutes < 1 OR p_grace_minutes > 10080 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_abandoned_grace_invalid';
  END IF;

  FOR v_order IN
    SELECT target_order.id
    FROM public.orders AS target_order
    WHERE target_order.payment_status = 'pending'
      AND target_order.order_status = 'pending'
      AND target_order.created_at <=
        pg_catalog.now() - pg_catalog.make_interval(mins => p_grace_minutes)
      AND NOT EXISTS (
        SELECT 1
        FROM public.payments AS payment
        WHERE payment.order_id = target_order.id
      )
    ORDER BY target_order.created_at ASC
    LIMIT 50
    FOR UPDATE OF target_order SKIP LOCKED
  LOOP
    PERFORM public.doku_restore_order_inventory_once(v_order.id, NULL);

    UPDATE public.orders AS target_order
    SET payment_status = 'expired',
        order_status = 'cancelled',
        updated_at = pg_catalog.now()
    WHERE target_order.id = v_order.id
      AND target_order.payment_status = 'pending'
      AND target_order.order_status = 'pending'
      AND NOT EXISTS (
        SELECT 1
        FROM public.payments AS payment
        WHERE payment.order_id = target_order.id
      );

    IF FOUND THEN
      v_expired_count := v_expired_count + 1;
    END IF;
  END LOOP;

  RETURN v_expired_count;
END;
$doku_expire_abandoned_pending_orders$;

ALTER FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  TO service_role;

COMMIT;
