BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS po_status text NOT NULL DEFAULT 'ready';

DO $ensure_products_po_status_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.products'::regclass
      AND constraint_row.conname = 'products_po_status_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_po_status_check
      CHECK (po_status IN ('preorder', 'ready'));
  END IF;
END;
$ensure_products_po_status_check$;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS dp_price numeric;

DO $ensure_product_variants_dp_price_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.product_variants'::regclass
      AND constraint_row.conname = 'product_variants_dp_price_check'
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT product_variants_dp_price_check
      CHECK (dp_price IS NULL OR (dp_price > 0 AND dp_price < price));
  END IF;
END;
$ensure_product_variants_dp_price_check$;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_status_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_status_check
  CHECK (
    payment_status IN (
      'pending',
      'partially_paid',
      'paid',
      'failed',
      'refunded',
      'expired'
    )
  );

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_scheme text NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS dp_amount numeric,
  ADD COLUMN IF NOT EXISTS paid_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS settlement_opened_at timestamptz;

DO $ensure_orders_payment_scheme_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.orders'::regclass
      AND constraint_row.conname = 'orders_payment_scheme_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_scheme_check
      CHECK (payment_scheme IN ('full', 'dp'));
  END IF;
END;
$ensure_orders_payment_scheme_check$;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_stage text NOT NULL DEFAULT 'full';

DO $ensure_payments_payment_stage_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.payments'::regclass
      AND constraint_row.conname = 'payments_payment_stage_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_payment_stage_check
      CHECK (payment_stage IN ('full', 'dp', 'final'));
  END IF;
END;
$ensure_payments_payment_stage_check$;

CREATE OR REPLACE FUNCTION public.admin_set_product_po_status(
  p_product_id uuid,
  p_po_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_set_product_po_status$
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_product_forbidden';
  END IF;

  IF p_product_id IS NULL OR p_po_status IS NULL OR p_po_status NOT IN ('preorder', 'ready') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_product_po_status_invalid';
  END IF;

  UPDATE public.products AS product
  SET po_status = p_po_status,
      updated_at = pg_catalog.now()
  WHERE product.id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_product_not_found';
  END IF;
END;
$admin_set_product_po_status$;

CREATE OR REPLACE FUNCTION public.admin_set_variant_dp_price(
  p_variant_id uuid,
  p_dp_price numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_set_variant_dp_price$
DECLARE
  v_variant public.product_variants%ROWTYPE;
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_variant_forbidden';
  END IF;

  IF p_variant_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_variant_dp_price_invalid';
  END IF;

  SELECT variant.*
  INTO v_variant
  FROM public.product_variants AS variant
  WHERE variant.id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_variant_not_found';
  END IF;

  IF p_dp_price IS NOT NULL AND (
    p_dp_price <= 0
    OR p_dp_price >= v_variant.price
    OR p_dp_price::text IN ('NaN', 'Infinity', '-Infinity')
    OR p_dp_price <> pg_catalog.round(p_dp_price, 2)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_variant_dp_price_invalid';
  END IF;

  UPDATE public.product_variants AS variant
  SET dp_price = p_dp_price,
      updated_at = pg_catalog.now()
  WHERE variant.id = p_variant_id;
END;
$admin_set_variant_dp_price$;

DROP FUNCTION IF EXISTS public.checkout_catalog_variant_idempotent(uuid, uuid);
DROP FUNCTION IF EXISTS public.checkout_catalog_variant(uuid);

CREATE OR REPLACE FUNCTION public.checkout_catalog_variant(
  p_address_id uuid,
  p_payment_scheme text DEFAULT 'full'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $checkout_catalog_variant$
DECLARE
  v_user_id uuid := auth.uid();
  v_cart_id uuid;
  v_address public.addresses%ROWTYPE;
  v_cart_item_ids uuid[] := ARRAY[]::uuid[];
  v_cart_item_count bigint;
  v_joined_item_count bigint;
  v_subtotal numeric := 0;
  v_dp_subtotal numeric := 0;
  v_payment_scheme text := COALESCE(pg_catalog.btrim(p_payment_scheme), 'full');
  v_order_id uuid;
  v_order_item_id uuid;
  v_updated_variant_id uuid;
  v_order_number text;
  v_attempt integer;
  v_item record;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'checkout_unauthenticated';
  END IF;

  IF v_payment_scheme NOT IN ('full', 'dp') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'checkout_payment_scheme_invalid';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  SELECT address.*
  INTO v_address
  FROM public.addresses AS address
  WHERE address.id = p_address_id
    AND address.user_id = v_user_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_address_invalid';
  END IF;

  SELECT cart.id
  INTO v_cart_id
  FROM public.carts AS cart
  WHERE cart.user_id = v_user_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_cart_empty';
  END IF;

  PERFORM 1
  FROM public.cart_items AS cart_item
  WHERE cart_item.cart_id = v_cart_id
  FOR UPDATE;

  PERFORM product.id
  FROM public.products AS product
  JOIN public.cart_items AS cart_item
    ON cart_item.product_id = product.id
  WHERE cart_item.cart_id = v_cart_id
  ORDER BY product.id
  FOR UPDATE OF product;

  SELECT pg_catalog.count(*)
  INTO v_cart_item_count
  FROM public.cart_items AS cart_item
  WHERE cart_item.cart_id = v_cart_id;

  IF v_cart_item_count = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_cart_empty';
  END IF;

  SELECT pg_catalog.count(*)
  INTO v_joined_item_count
  FROM public.cart_items AS cart_item
  JOIN public.products AS product
    ON product.id = cart_item.product_id
  JOIN public.product_variants AS variant
    ON variant.id = cart_item.variant_id
   AND variant.product_id = cart_item.product_id
  WHERE cart_item.cart_id = v_cart_id;

  IF v_joined_item_count <> v_cart_item_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_product_unavailable';
  END IF;

  FOR v_item IN
    SELECT
      cart_item.id,
      cart_item.product_id,
      cart_item.variant_id,
      cart_item.quantity,
      product.title,
      product.status AS product_status,
      product.is_catalog,
      product.po_status,
      variant.sku,
      variant.label AS variant_label,
      variant.price,
      variant.dp_price,
      variant.stock,
      variant.status AS variant_status
    FROM public.cart_items AS cart_item
    JOIN public.products AS product
      ON product.id = cart_item.product_id
    JOIN public.product_variants AS variant
      ON variant.id = cart_item.variant_id
     AND variant.product_id = cart_item.product_id
    WHERE cart_item.cart_id = v_cart_id
    ORDER BY variant.id, cart_item.id
    FOR UPDATE OF cart_item, variant
  LOOP
    IF v_item.product_status <> 'active'
      OR NOT v_item.is_catalog
      OR v_item.variant_status <> 'active'
    THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_product_unavailable';
    END IF;

    IF v_item.quantity IS NULL OR v_item.quantity < 1 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'checkout_quantity_invalid';
    END IF;

    IF v_item.quantity > v_item.stock THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_stock_insufficient';
    END IF;

    IF v_payment_scheme = 'dp' THEN
      IF v_item.po_status <> 'preorder'
        OR v_item.dp_price IS NULL
        OR v_item.dp_price <= 0
        OR v_item.dp_price >= v_item.price
      THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_dp_not_eligible';
      END IF;
      v_dp_subtotal := v_dp_subtotal + (v_item.dp_price * v_item.quantity);
    END IF;

    v_subtotal := v_subtotal + (v_item.price * v_item.quantity);
    v_cart_item_ids := pg_catalog.array_append(v_cart_item_ids, v_item.id);
  END LOOP;

  FOR v_attempt IN 1..10 LOOP
    v_order_number :=
      'KSH-'
      || pg_catalog.to_char(
        pg_catalog.timezone('UTC', pg_catalog.clock_timestamp()),
        'YYYYMMDD'
      )
      || '-'
      || pg_catalog.upper(
        pg_catalog.substr(
          pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
          1,
          6
        )
      );

    INSERT INTO public.orders (
      user_id,
      order_number,
      subtotal,
      shipping_fee,
      discount,
      total_price,
      payment_status,
      order_status,
      payment_scheme,
      dp_amount,
      paid_amount,
      shipping_address,
      notes
    )
    VALUES (
      v_user_id,
      v_order_number,
      v_subtotal,
      0,
      0,
      v_subtotal,
      'pending',
      'pending',
      v_payment_scheme,
      CASE WHEN v_payment_scheme = 'dp' THEN v_dp_subtotal ELSE NULL END,
      0,
      pg_catalog.jsonb_build_object(
        'id', v_address.id,
        'label', v_address.label,
        'recipient_name', v_address.recipient_name,
        'phone_number', v_address.phone_number,
        'address_line', v_address.address_line,
        'city', v_address.city,
        'province', v_address.province,
        'postal_code', v_address.postal_code
      ),
      ''
    )
    ON CONFLICT (order_number) DO NOTHING
    RETURNING id INTO v_order_id;

    EXIT WHEN v_order_id IS NOT NULL;
  END LOOP;

  IF v_order_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_order_number_unavailable';
  END IF;

  FOR v_item IN
    SELECT
      cart_item.product_id,
      cart_item.variant_id,
      cart_item.quantity,
      product.title,
      variant.sku,
      variant.label AS variant_label,
      variant.price,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'group', option_group.name,
              'value', option_value.value
            )
            ORDER BY option_group.sort_order, option_value.sort_order
          )
          FROM public.product_variant_option_values AS mapping
          JOIN public.product_option_groups AS option_group
            ON option_group.id = mapping.option_group_id
           AND option_group.product_id = mapping.product_id
          JOIN public.product_option_values AS option_value
            ON option_value.id = mapping.option_value_id
           AND option_value.product_id = mapping.product_id
           AND option_value.option_group_id = mapping.option_group_id
          WHERE mapping.variant_id = variant.id
        ),
        '[]'::jsonb
      ) AS option_snapshot
    FROM public.cart_items AS cart_item
    JOIN public.products AS product
      ON product.id = cart_item.product_id
    JOIN public.product_variants AS variant
      ON variant.id = cart_item.variant_id
     AND variant.product_id = cart_item.product_id
    WHERE cart_item.cart_id = v_cart_id
      AND cart_item.id = ANY(v_cart_item_ids)
    ORDER BY variant.id
  LOOP
    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_title,
      quantity,
      unit_price,
      subtotal,
      variant_id,
      variant_sku_snapshot,
      variant_label_snapshot,
      variant_options_snapshot
    )
    VALUES (
      v_order_id,
      v_item.product_id,
      v_item.title,
      v_item.quantity,
      v_item.price,
      v_item.price * v_item.quantity,
      v_item.variant_id,
      v_item.sku,
      v_item.variant_label,
      v_item.option_snapshot
    )
    RETURNING id INTO v_order_item_id;

    UPDATE public.product_variants AS variant
    SET stock = variant.stock - v_item.quantity,
        updated_at = pg_catalog.now()
    WHERE variant.id = v_item.variant_id
      AND variant.stock >= v_item.quantity
    RETURNING variant.id INTO v_updated_variant_id;

    IF v_updated_variant_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'checkout_stock_insufficient';
    END IF;

    INSERT INTO public.inventory_movements (
      variant_id, order_id, order_item_id, movement_type, quantity_delta, reason, created_by
    )
    VALUES (
      v_item.variant_id,
      v_order_id,
      v_order_item_id,
      'checkout_decrement',
      -v_item.quantity,
      'Checkout ' || v_order_number,
      v_user_id
    );
  END LOOP;

  UPDATE public.products AS product
  SET
    stock = COALESCE((
      SELECT pg_catalog.sum(variant.stock)::integer
      FROM public.product_variants AS variant
      WHERE variant.product_id = product.id
        AND variant.status = 'active'
    ), 0),
    updated_at = pg_catalog.now()
  WHERE product.id IN (
    SELECT cart_item.product_id
    FROM public.cart_items AS cart_item
    WHERE cart_item.id = ANY(v_cart_item_ids)
  );

  DELETE FROM public.cart_items
  WHERE cart_id = v_cart_id
    AND id = ANY(v_cart_item_ids);

  RETURN v_order_id;
END;
$checkout_catalog_variant$;

CREATE OR REPLACE FUNCTION public.checkout_catalog_variant_idempotent(
  p_address_id uuid,
  p_idempotency_key uuid,
  p_payment_scheme text DEFAULT 'full'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $checkout_catalog_variant_idempotent$
DECLARE
  v_user_id uuid := auth.uid();
  v_address_id uuid;
  v_order_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'checkout_unauthenticated';
  END IF;
  IF p_address_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'checkout_idempotency_invalid';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  INSERT INTO public.checkout_idempotency (
    user_id, idempotency_key, address_id
  )
  VALUES (v_user_id, p_idempotency_key, p_address_id)
  ON CONFLICT (user_id, idempotency_key) DO NOTHING;

  SELECT request.address_id, request.order_id
  INTO v_address_id, v_order_id
  FROM public.checkout_idempotency AS request
  WHERE request.user_id = v_user_id
    AND request.idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF v_address_id IS DISTINCT FROM p_address_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'checkout_idempotency_conflict';
  END IF;
  IF v_order_id IS NOT NULL THEN
    RETURN v_order_id;
  END IF;

  v_order_id := public.checkout_catalog_variant(p_address_id, p_payment_scheme);
  UPDATE public.checkout_idempotency AS request
  SET order_id = v_order_id,
      updated_at = pg_catalog.now()
  WHERE request.user_id = v_user_id
    AND request.idempotency_key = p_idempotency_key;

  RETURN v_order_id;
END;
$checkout_catalog_variant_idempotent$;

ALTER FUNCTION public.admin_set_product_po_status(uuid, text) OWNER TO postgres;
ALTER FUNCTION public.admin_set_variant_dp_price(uuid, numeric) OWNER TO postgres;
ALTER FUNCTION public.checkout_catalog_variant(uuid, text) OWNER TO postgres;
ALTER FUNCTION public.checkout_catalog_variant_idempotent(uuid, uuid, text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_set_product_po_status(uuid, text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_product_po_status(uuid, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_variant_dp_price(uuid, numeric)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_variant_dp_price(uuid, numeric)
  TO authenticated;

REVOKE ALL ON FUNCTION public.checkout_catalog_variant(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.checkout_catalog_variant_idempotent(uuid, uuid, text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.checkout_catalog_variant_idempotent(uuid, uuid, text)
  TO authenticated;

COMMIT;
