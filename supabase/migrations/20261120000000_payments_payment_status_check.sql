BEGIN;

DO $ensure_payments_payment_status_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_row
    WHERE constraint_row.conrelid = 'public.payments'::regclass
      AND constraint_row.conname = 'payments_payment_status_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_payment_status_check
      CHECK (
        payment_status IN (
          'pending',
          'paid',
          'failed',
          'expired',
          'refunded',
          'cancelled'
        )
      );
  END IF;
END;
$ensure_payments_payment_status_check$;

COMMIT;
