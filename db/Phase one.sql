-- Kayan Lib production schema initialization
--
-- PostgreSQL database dump
--



-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: add_commission(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_commission() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.item_type='TEACHER_BOOKLET' AND NEW.teacher_id IS NOT NULL THEN
    INSERT INTO teacher_commissions(
      teacher_id, student_order_item_id, quantity, commission_per_copy, total_amount, status
    ) VALUES (
      NEW.teacher_id, NEW.id, NEW.quantity, NEW.teacher_commission_per_copy,
      NEW.quantity * NEW.teacher_commission_per_copy, 'PENDING'
    );
  END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_allocation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_allocation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE p record; o record;
BEGIN
  SELECT x.amount, x.transaction_type, a.teacher_id INTO p
    FROM account_transactions x
    JOIN teacher_accounts a ON a.id = x.account_id
    WHERE x.id = NEW.account_transaction_id FOR UPDATE OF x;
  SELECT teacher_id, status INTO o FROM teacher_orders WHERE id = NEW.teacher_order_id FOR UPDATE;
  IF p.transaction_type NOT IN ('TEACHER_PAYMENT', 'DEBT_SETTLEMENT') THEN RAISE EXCEPTION 'NOT_A_PAYMENT'; END IF;
  IF p.teacher_id <> o.teacher_id THEN RAISE EXCEPTION 'ORDER_TEACHER_MISMATCH'; END IF;
  IF o.status = 'CANCELLED' THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
  IF NEW.amount + (
    SELECT coalesce(sum(tp.amount), 0)
    FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE tp.account_transaction_id = NEW.account_transaction_id AND r.id IS NULL
  ) > p.amount THEN
    RAISE EXCEPTION 'PAYMENT_EXCEEDS_AVAILABLE_AMOUNT';
  END IF;
  IF NEW.amount + (
    SELECT coalesce(sum(tp.amount), 0)
    FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE tp.teacher_order_id = NEW.teacher_order_id AND r.id IS NULL
  ) > (
    SELECT coalesce(sum(quantity * unit_price), 0)
    FROM teacher_order_items
    WHERE teacher_order_id = NEW.teacher_order_id
  ) THEN
    RAISE EXCEPTION 'ALLOCATION_EXCEEDS_ORDER_OUTSTANDING';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_allocation_reversal(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_allocation_reversal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE a record;
BEGIN
  SELECT id, amount INTO a FROM teacher_order_payments WHERE id = NEW.allocation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ALLOCATION_NOT_FOUND'; END IF;
  IF NEW.amount <> a.amount THEN RAISE EXCEPTION 'REVERSAL_AMOUNT_MISMATCH'; END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_delivery(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_delivery() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ DECLARE i record; BEGIN
 SELECT * INTO i FROM student_order_items WHERE id=NEW.student_order_item_id;
 PERFORM 1 FROM student_orders WHERE id=i.student_order_id FOR UPDATE;
 IF TG_TABLE_NAME='student_cancellation_items' THEN
  IF (SELECT student_order_id FROM student_cancellations WHERE id=NEW.cancellation_id)<>i.student_order_id THEN RAISE EXCEPTION 'ITEM_ORDER_MISMATCH'; END IF;
 END IF;
 IF NEW.quantity+(SELECT coalesce(sum(quantity),0) FROM student_deliveries WHERE student_order_item_id=i.id)
   +(SELECT coalesce(sum(quantity),0) FROM student_cancellation_items WHERE student_order_item_id=i.id)>i.quantity
 THEN RAISE EXCEPTION 'QUANTITY_NOT_AVAILABLE'; END IF;
 RETURN NEW; END $$;


--
-- Name: guard_free_print_cancellation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_free_print_cancellation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  item student_order_free_printing%ROWTYPE;
  cancellation_order_id BIGINT;
  delivered INTEGER;
  cancelled INTEGER;
BEGIN
  SELECT * INTO item FROM student_order_free_printing WHERE id = NEW.free_printing_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FREE_PRINT_ITEM_NOT_FOUND'; END IF;
  SELECT student_order_id INTO cancellation_order_id FROM student_cancellations WHERE id = NEW.cancellation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CANCELLATION_NOT_FOUND'; END IF;
  IF cancellation_order_id IS DISTINCT FROM item.student_order_id THEN
    RAISE EXCEPTION 'ITEM_ORDER_MISMATCH';
  END IF;
  SELECT coalesce(sum(d.quantity), 0) INTO delivered
    FROM student_free_print_deliveries d WHERE d.student_order_free_printing_id = item.id;
  SELECT coalesce(sum(c.quantity), 0) INTO cancelled
    FROM student_free_print_cancellations c WHERE c.free_printing_item_id = item.id;
  IF delivered + cancelled + NEW.quantity > item.quantity THEN
    RAISE EXCEPTION 'QUANTITY_NOT_AVAILABLE';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_free_print_delivery(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_free_print_delivery() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  item student_order_free_printing%ROWTYPE;
  delivered INTEGER;
  cancelled INTEGER;
BEGIN
  SELECT * INTO item FROM student_order_free_printing WHERE id = NEW.student_order_free_printing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FREE_PRINT_ITEM_NOT_FOUND'; END IF;
  SELECT coalesce(sum(d.quantity), 0) INTO delivered
    FROM student_free_print_deliveries d WHERE d.student_order_free_printing_id = item.id;
  SELECT coalesce(sum(c.quantity), 0) INTO cancelled
    FROM student_free_print_cancellations c WHERE c.free_printing_item_id = item.id;
  IF delivered + cancelled + NEW.quantity > item.quantity THEN
    RAISE EXCEPTION 'DELIVERY_EXCEEDS_REMAINING';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_ledger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_ledger() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
 PERFORM 1 FROM teacher_accounts WHERE id=NEW.account_id FOR UPDATE;
 IF NEW.balance_effect<0 AND (SELECT coalesce(sum(balance_effect),0) FROM account_transactions WHERE account_id=NEW.account_id)+NEW.balance_effect<0
 THEN RAISE EXCEPTION 'INSUFFICIENT_ACCOUNT_BALANCE'; END IF;
 RETURN NEW; END $$;


--
-- Name: guard_refund(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_refund() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
 PERFORM 1 FROM student_orders WHERE id=NEW.student_order_id FOR UPDATE;
 IF NEW.amount>(SELECT refund_due FROM v_student_orders WHERE id=NEW.student_order_id) THEN RAISE EXCEPTION 'REFUND_EXCEEDS_DUE'; END IF;
 RETURN NEW; END $$;


--
-- Name: guard_settlement(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_settlement() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
 PERFORM 1 FROM commission_recoveries WHERE id=NEW.recovery_id FOR UPDATE;
 IF NEW.amount>(SELECT due FROM v_recoveries WHERE id=NEW.recovery_id) THEN RAISE EXCEPTION 'SETTLEMENT_EXCEEDS_DUE'; END IF;
 RETURN NEW; END $$;


--
-- Name: guard_student_payment(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_student_payment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
 PERFORM 1 FROM student_orders WHERE id=NEW.student_order_id FOR UPDATE;
 IF NEW.amount>(SELECT outstanding FROM v_student_orders WHERE id=NEW.student_order_id) THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 RETURN NEW; END $$;


--
-- Name: guard_teacher_cancel(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_teacher_cancel() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.status = 'CANCELLED' AND NEW.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'ORDER_CANCELLED';
  END IF;
  IF NEW.status = 'CANCELLED' AND EXISTS (
    SELECT 1 FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE tp.teacher_order_id = NEW.id AND r.id IS NULL
  ) THEN
    RAISE EXCEPTION 'ORDER_HAS_PAYMENTS';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: guard_teacher_order_item_delivery(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_teacher_order_item_delivery() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE';
  END IF;
  IF (to_jsonb(NEW) - 'delivered_quantity') IS DISTINCT FROM
     (to_jsonb(OLD) - 'delivered_quantity') THEN
    RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE';
  END IF;
  IF NEW.delivered_quantity <= OLD.delivered_quantity THEN
    RAISE EXCEPTION 'TEACHER_ORDER_DELIVERY_MUST_INCREASE';
  END IF;
  IF NEW.delivered_quantity > NEW.quantity THEN
    RAISE EXCEPTION 'TEACHER_ORDER_DELIVERY_EXCEEDS_ORDERED';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE'; END $$;


--
-- Name: reverse_commission(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reverse_commission() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE c record; amt numeric(12,2); take numeric(12,2):=0; acc bigint; tx bigint; rev bigint;
BEGIN
  SELECT * INTO c FROM teacher_commissions WHERE student_order_item_id = NEW.student_order_item_id FOR UPDATE;
  amt := NEW.quantity * c.commission_per_copy;
  IF coalesce(amt, 0) = 0 THEN RETURN NEW; END IF;
  IF c.status = 'CREDITED' THEN
    SELECT account_id INTO acc FROM account_transactions WHERE id = c.credited_transaction_id;
    PERFORM 1 FROM teacher_accounts WHERE id = acc FOR UPDATE;
    SELECT least(amt, greatest(coalesce(sum(balance_effect), 0), 0)) INTO take
      FROM account_transactions WHERE account_id = acc;
    IF take > 0 THEN
      INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, reverses_transaction_id, notes)
      VALUES(acc, 'COMMISSION_REVERSAL', take, -take, c.credited_transaction_id, 'cancellation ' || NEW.cancellation_id)
      RETURNING id INTO tx;
    END IF;
  END IF;
  INSERT INTO commission_reversals(commission_id, cancellation_item_id, amount, account_transaction_id)
  VALUES(c.id, NEW.id, amt, tx) RETURNING id INTO rev;
  IF c.status = 'CREDITED' AND amt > take THEN
    INSERT INTO commission_recoveries(reversal_id, teacher_id, amount) VALUES(rev, c.teacher_id, amt - take);
  END IF;
  IF c.status IN ('PENDING', 'CONFIRMED') AND (SELECT sum(amount) FROM commission_reversals WHERE commission_id = c.id) = c.total_amount THEN
    UPDATE teacher_commissions SET status = 'REVERSED' WHERE id = c.id;
  END IF;
  RETURN NEW;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: account_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_transactions (
    id bigint NOT NULL,
    account_id bigint NOT NULL,
    transaction_type text NOT NULL,
    amount numeric(12,2) NOT NULL,
    balance_effect numeric(12,2) NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    payment_method text,
    reference_number text,
    notes text,
    created_by text,
    reverses_transaction_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_transactions_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT account_transactions_check CHECK ((((transaction_type = ANY (ARRAY['DEPOSIT'::text, 'COMMISSION_CREDIT'::text])) AND (balance_effect = amount)) OR ((transaction_type = ANY (ARRAY['WITHDRAWAL'::text, 'COMMISSION_REVERSAL'::text, 'DEBT_SETTLEMENT'::text])) AND (balance_effect = (- amount))) OR ((transaction_type = 'TEACHER_PAYMENT'::text) AND (balance_effect = (0)::numeric)))),
    CONSTRAINT account_tx_payment_method_chk CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['CASH'::text, 'VODAFONE_CASH'::text, 'INSTA_PAY'::text, 'FAWRY'::text, 'OTHER'::text]))))
);


--
-- Name: account_transactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.account_transactions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.account_transactions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.books (
    id bigint NOT NULL,
    title text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    owner_teacher_id bigint,
    selling_price numeric(12,2),
    library_price numeric(12,2),
    teacher_commission numeric(12,2),
    educational_stage text,
    grade_year text,
    booklet_kind text DEFAULT 'EXTERNAL'::text NOT NULL,
    external_portrait_price numeric(12,2),
    external_landscape_price numeric(12,2),
    subject_name text,
    CONSTRAINT books_booklet_kind_check CHECK ((booklet_kind = ANY (ARRAY['TEACHER_BOOKLET'::text, 'EXTERNAL'::text]))),
    CONSTRAINT books_educational_stage_check CHECK (((educational_stage IS NULL) OR (educational_stage = ANY (ARRAY['PRIMARY'::text, 'PREPARATORY'::text, 'SECONDARY'::text])))),
    CONSTRAINT books_external_prices_nonneg CHECK ((((external_portrait_price IS NULL) OR (external_portrait_price >= (0)::numeric)) AND ((external_landscape_price IS NULL) OR (external_landscape_price >= (0)::numeric)))),
    CONSTRAINT books_grade_year_check CHECK (((grade_year IS NULL) OR (grade_year = ANY (ARRAY['FIRST'::text, 'SECOND'::text, 'THIRD'::text, 'FOURTH'::text, 'FIFTH'::text, 'SIXTH'::text])))),
    CONSTRAINT books_prices_nonneg CHECK ((((selling_price IS NULL) OR (selling_price >= (0)::numeric)) AND ((library_price IS NULL) OR (library_price >= (0)::numeric)) AND ((teacher_commission IS NULL) OR (teacher_commission >= (0)::numeric)))),
    CONSTRAINT books_primary_grade_check CHECK (((educational_stage IS NULL) OR (grade_year IS NULL) OR ((educational_stage = 'PRIMARY'::text) AND (grade_year = ANY (ARRAY['FIRST'::text, 'SECOND'::text, 'THIRD'::text, 'FOURTH'::text, 'FIFTH'::text, 'SIXTH'::text]))) OR ((educational_stage = ANY (ARRAY['PREPARATORY'::text, 'SECONDARY'::text])) AND (grade_year = ANY (ARRAY['FIRST'::text, 'SECOND'::text, 'THIRD'::text])))))
);


--
-- Name: books_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.books ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.books_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: commission_recoveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_recoveries (
    id bigint NOT NULL,
    reversal_id bigint NOT NULL,
    teacher_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT commission_recoveries_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: commission_recoveries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.commission_recoveries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.commission_recoveries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: commission_reversals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_reversals (
    id bigint NOT NULL,
    commission_id bigint NOT NULL,
    cancellation_item_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    account_transaction_id bigint,
    CONSTRAINT commission_reversals_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: commission_reversals_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.commission_reversals ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.commission_reversals_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: free_print_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.free_print_requests (
    id bigint NOT NULL,
    student_order_id bigint,
    description text NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(12,2) DEFAULT 0 NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT free_print_requests_quantity_check CHECK ((quantity > 0))
);


--
-- Name: free_print_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.free_print_requests ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.free_print_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    key text NOT NULL,
    request_hash text NOT NULL,
    response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.logs (
    id bigint NOT NULL,
    event_type text NOT NULL,
    entity_type text NOT NULL,
    entity_id bigint,
    teacher_id bigint,
    title text NOT NULL,
    details jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text
);


--
-- Name: logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.logs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: recovery_settlements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recovery_settlements (
    id bigint NOT NULL,
    recovery_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    account_transaction_id bigint,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT recovery_settlements_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: recovery_settlements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.recovery_settlements ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.recovery_settlements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    key text NOT NULL,
    value text NOT NULL,
    description text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: student_cancellation_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_cancellation_items (
    id bigint NOT NULL,
    cancellation_id bigint NOT NULL,
    student_order_item_id bigint NOT NULL,
    quantity integer NOT NULL,
    CONSTRAINT student_cancellation_items_quantity_check CHECK ((quantity > 0))
);


--
-- Name: student_cancellation_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_cancellation_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_cancellation_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_cancellations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_cancellations (
    id bigint NOT NULL,
    student_order_id bigint NOT NULL,
    reason text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_cancellations_reason_check CHECK ((btrim(reason) <> ''::text))
);


--
-- Name: student_cancellations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_cancellations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_cancellations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_deliveries (
    id bigint NOT NULL,
    student_order_item_id bigint NOT NULL,
    quantity integer NOT NULL,
    delivered_at timestamp with time zone DEFAULT now() NOT NULL,
    delivered_by text,
    notes text,
    CONSTRAINT student_deliveries_quantity_check CHECK ((quantity > 0))
);


--
-- Name: student_deliveries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_deliveries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_deliveries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_free_print_cancellations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_free_print_cancellations (
    id bigint NOT NULL,
    cancellation_id bigint NOT NULL,
    free_printing_item_id bigint NOT NULL,
    quantity integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_free_print_cancellations_quantity_check CHECK ((quantity > 0))
);


--
-- Name: student_free_print_cancellations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_free_print_cancellations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_free_print_cancellations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_free_print_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_free_print_deliveries (
    id bigint NOT NULL,
    student_order_free_printing_id bigint CONSTRAINT student_free_print_deliveri_student_order_free_printin_not_null NOT NULL,
    quantity integer NOT NULL,
    delivered_at date DEFAULT CURRENT_DATE NOT NULL,
    delivered_by text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_free_print_deliveries_quantity_check CHECK ((quantity > 0))
);


--
-- Name: student_free_print_deliveries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_free_print_deliveries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_free_print_deliveries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_order_free_printing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_order_free_printing (
    id bigint NOT NULL,
    student_order_id bigint NOT NULL,
    description text,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    delivered_quantity integer DEFAULT 0 NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_order_free_printing_delivered_quantity_check CHECK ((delivered_quantity >= 0)),
    CONSTRAINT student_order_free_printing_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT student_order_free_printing_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: student_order_free_printing_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_order_free_printing ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_order_free_printing_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_order_items (
    id bigint NOT NULL,
    student_order_id bigint NOT NULL,
    book_id bigint NOT NULL,
    quantity integer NOT NULL,
    unit_sell_price numeric(12,2) NOT NULL,
    teacher_commission_per_copy numeric(12,2) NOT NULL,
    item_notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    teacher_id bigint,
    orientation text,
    item_type text NOT NULL,
    educational_stage text,
    grade_year text,
    subject_name text,
    CONSTRAINT student_order_items_item_type_check CHECK ((item_type = ANY (ARRAY['EXTERNAL_BOOK'::text, 'TEACHER_BOOKLET'::text]))),
    CONSTRAINT student_order_items_orientation_check CHECK (((orientation IS NULL) OR (orientation = ANY (ARRAY['PORTRAIT'::text, 'LANDSCAPE'::text])))),
    CONSTRAINT student_order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT student_order_items_teacher_commission_per_copy_check CHECK ((teacher_commission_per_copy >= (0)::numeric)),
    CONSTRAINT student_order_items_unit_sell_price_check CHECK ((unit_sell_price >= (0)::numeric))
);


--
-- Name: student_order_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_order_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_order_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_order_payments (
    id bigint NOT NULL,
    student_order_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    paid_at timestamp with time zone DEFAULT now() NOT NULL,
    payment_method text,
    reference_number text,
    notes text,
    received_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_order_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT student_pay_method_chk CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['CASH'::text, 'VODAFONE_CASH'::text, 'INSTA_PAY'::text, 'FAWRY'::text, 'OTHER'::text]))))
);


--
-- Name: student_order_payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_order_payments ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_order_payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_orders (
    id bigint NOT NULL,
    order_number text,
    teacher_id bigint,
    student_name text NOT NULL,
    student_phone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text NOT NULL,
    notes text,
    created_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    guardian_phone text,
    paid_amount numeric(12,2) DEFAULT 0 NOT NULL,
    delivery_date date,
    invoice_number text
);


--
-- Name: student_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_orders ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_refunds (
    id bigint NOT NULL,
    student_order_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    refunded_at timestamp with time zone DEFAULT now() NOT NULL,
    notes text,
    created_by text,
    payment_method text,
    CONSTRAINT student_refund_method_chk CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['CASH'::text, 'VODAFONE_CASH'::text, 'INSTA_PAY'::text, 'FAWRY'::text, 'OTHER'::text])))),
    CONSTRAINT student_refunds_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: student_refunds_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_refunds ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_refunds_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_accounts (
    id bigint NOT NULL,
    teacher_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    notes text
);


--
-- Name: teacher_accounts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_accounts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_accounts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_books (
    id bigint NOT NULL,
    teacher_id bigint NOT NULL,
    book_id bigint NOT NULL,
    library_price numeric(12,2) NOT NULL,
    student_sell_price numeric(12,2) NOT NULL,
    teacher_commission_per_copy numeric(12,2) NOT NULL,
    notes text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teacher_books_prices_nonneg CHECK (((library_price >= (0)::numeric) AND (student_sell_price >= (0)::numeric) AND (teacher_commission_per_copy >= (0)::numeric)))
);


--
-- Name: teacher_books_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_books ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_books_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_commissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_commissions (
    id bigint NOT NULL,
    teacher_id bigint NOT NULL,
    student_order_item_id bigint NOT NULL,
    quantity integer NOT NULL,
    commission_per_copy numeric(12,2) NOT NULL,
    total_amount numeric(12,2) NOT NULL,
    status text NOT NULL,
    credited_transaction_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    credited_at timestamp with time zone,
    notes text,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    CONSTRAINT teacher_commissions_check CHECK ((total_amount = ((quantity)::numeric * commission_per_copy))),
    CONSTRAINT teacher_commissions_check1 CHECK (((status = 'CREDITED'::text) = (credited_transaction_id IS NOT NULL))),
    CONSTRAINT teacher_commissions_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'CONFIRMED'::text, 'CREDITED'::text, 'REVERSED'::text])))
);


--
-- Name: teacher_commissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_commissions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_commissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_order_items (
    id bigint NOT NULL,
    teacher_order_id bigint NOT NULL,
    book_id bigint NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    item_notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    educational_stage text,
    grade_year text,
    booklet_name text,
    delivered_quantity integer DEFAULT 0 NOT NULL,
    CONSTRAINT teacher_order_item_delivery_quantity_check CHECK (((delivered_quantity >= 0) AND (delivered_quantity <= quantity))),
    CONSTRAINT teacher_order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT teacher_order_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: teacher_order_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_order_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_order_payment_reversals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_order_payment_reversals (
    id bigint NOT NULL,
    allocation_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    reason text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teacher_order_payment_reversals_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT teacher_order_payment_reversals_reason_check CHECK ((btrim(reason) <> ''::text))
);


--
-- Name: teacher_order_payment_reversals_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_order_payment_reversals ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_order_payment_reversals_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_order_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_order_payments (
    id bigint NOT NULL,
    teacher_order_id bigint NOT NULL,
    account_transaction_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    allocated_at timestamp with time zone DEFAULT now() NOT NULL,
    notes text,
    CONSTRAINT teacher_order_payments_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: teacher_order_payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_order_payments ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_order_payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teacher_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_orders (
    id bigint NOT NULL,
    order_number text,
    teacher_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text NOT NULL,
    notes text,
    created_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    due_date date,
    paid_amount numeric(12,2) DEFAULT 0 NOT NULL,
    delivery_status text DEFAULT 'REGISTERED'::text NOT NULL,
    payment_status text DEFAULT 'UNPAID'::text NOT NULL,
    invoice_number text,
    fulfillment_notes text,
    telegram_notification_attempted_at timestamp with time zone,
    telegram_notification_sent_at timestamp with time zone,
    telegram_notification_error text,
    CONSTRAINT teacher_orders_delivery_status_check CHECK ((delivery_status = ANY (ARRAY['REGISTERED'::text, 'PARTIAL'::text, 'DELIVERED'::text]))),
    CONSTRAINT teacher_orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['UNPAID'::text, 'PARTIAL'::text, 'PAID'::text])))
);


--
-- Name: teacher_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teacher_orders ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teacher_orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teachers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teachers (
    id bigint NOT NULL,
    name text NOT NULL,
    phone_number text,
    whatsapp_number text,
    email text,
    notes text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: teachers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.teachers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.teachers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id bigint NOT NULL,
    username text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    display_name text,
    token_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    teacher_id bigint,
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['OWNER'::text, 'STAFF'::text, 'TEACHER'::text]))),
    CONSTRAINT users_teacher_role_link CHECK ((((role = 'TEACHER'::text) AND (teacher_id IS NOT NULL)) OR (role <> 'TEACHER'::text)))
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.users ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: v_commissions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_commissions AS
 SELECT c.id,
    c.teacher_id,
    c.status,
    (c.total_amount - COALESCE(rev.amount, (0)::numeric)) AS net,
    t.name AS teacher_name,
    si.student_order_id,
    c.student_order_item_id,
    so.student_name,
    so.order_number AS student_order_number,
    si.book_id,
    b.title AS book_title,
    c.quantity,
    c.commission_per_copy,
    c.total_amount,
    COALESCE(rev.amount, (0)::numeric) AS reversed_amount,
    c.credited_transaction_id,
    c.created_at,
    c.credited_at,
    c.notes,
    c.confirmed_at,
    c.confirmed_by
   FROM (((((public.teacher_commissions c
     JOIN public.teachers t ON ((t.id = c.teacher_id)))
     JOIN public.student_order_items si ON ((si.id = c.student_order_item_id)))
     JOIN public.student_orders so ON ((so.id = si.student_order_id)))
     JOIN public.books b ON ((b.id = si.book_id)))
     LEFT JOIN ( SELECT commission_reversals.commission_id,
            sum(commission_reversals.amount) AS amount
           FROM public.commission_reversals
          GROUP BY commission_reversals.commission_id) rev ON ((rev.commission_id = c.id)));


--
-- Name: v_recoveries; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_recoveries AS
 SELECT r.id,
    r.teacher_id,
    t.name AS teacher,
    r.amount,
    (r.amount - COALESCE(( SELECT sum(recovery_settlements.amount) AS sum
           FROM public.recovery_settlements
          WHERE (recovery_settlements.recovery_id = r.id)), (0)::numeric)) AS due
   FROM (public.commission_recoveries r
     JOIN public.teachers t ON ((t.id = r.teacher_id)));


--
-- Name: v_student_orders; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_student_orders AS
 SELECT o.id,
    o.teacher_id,
    COALESCE(teacher_names.names,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM public.student_order_free_printing fp
              WHERE (fp.student_order_id = o.id))) THEN 'طباعة حرة'::text
            ELSE NULL::text
        END) AS teacher,
    o.student_name,
    o.created_at,
    i.total,
    p.paid,
    r.refunded,
    GREATEST(((i.total - p.paid) + r.refunded), (0)::numeric) AS outstanding,
    GREATEST(((p.paid - r.refunded) - i.total), (0)::numeric) AS refund_due,
    i.ordered,
    d.delivered,
    i.cancelled,
    o.order_number,
    o.student_phone,
    o.guardian_phone,
    o.paid_amount,
    o.delivery_date,
    o.invoice_number,
    o.notes,
        CASE
            WHEN ((i.ordered > 0) AND (i.cancelled >= (i.ordered)::numeric) AND (p.paid <= r.refunded)) THEN 'CANCELLED'::text
            WHEN ((i.total > (0)::numeric) AND ((p.paid - r.refunded) >= i.total)) THEN 'PAID'::text
            WHEN ((p.paid - r.refunded) > (0)::numeric) THEN 'PARTIAL'::text
            ELSE 'UNPAID'::text
        END AS payment_status,
        CASE
            WHEN ((i.ordered > 0) AND (i.cancelled >= (i.ordered)::numeric)) THEN 'CANCELLED'::text
            WHEN ((d.delivered > 0) AND ((d.delivered)::numeric >= ((i.ordered)::numeric - i.cancelled))) THEN 'DELIVERED'::text
            WHEN (d.delivered > 0) THEN 'PARTIAL'::text
            ELSE 'NOT_DELIVERED'::text
        END AS delivery_status,
    o.created_by,
    o.updated_at
   FROM (((((public.student_orders o
     LEFT JOIN LATERAL ( SELECT string_agg(DISTINCT t.name, ', '::text ORDER BY t.name) AS names
           FROM (public.student_order_items soi
             JOIN public.teachers t ON ((t.id = soi.teacher_id)))
          WHERE (soi.student_order_id = o.id)) teacher_names ON (true))
     CROSS JOIN LATERAL ( SELECT (COALESCE(( SELECT sum((((s.quantity - c.q))::numeric * s.unit_sell_price)) AS sum
                   FROM (public.student_order_items s
                     CROSS JOIN LATERAL ( SELECT COALESCE(sum(sci.quantity), (0)::bigint) AS q
                           FROM public.student_cancellation_items sci
                          WHERE (sci.student_order_item_id = s.id)) c)
                  WHERE (s.student_order_id = o.id)), (0)::numeric) + COALESCE(( SELECT sum((((fp.quantity - fc.q))::numeric * fp.unit_price)) AS sum
                   FROM (public.student_order_free_printing fp
                     CROSS JOIN LATERAL ( SELECT COALESCE(sum(fc_item.quantity), (0)::bigint) AS q
                           FROM public.student_free_print_cancellations fc_item
                          WHERE (fc_item.free_printing_item_id = fp.id)) fc)
                  WHERE (fp.student_order_id = o.id)), (0)::numeric)) AS total,
            (COALESCE(( SELECT sum(student_order_items.quantity) AS sum
                   FROM public.student_order_items
                  WHERE (student_order_items.student_order_id = o.id)), (0)::bigint) + COALESCE(( SELECT sum(student_order_free_printing.quantity) AS sum
                   FROM public.student_order_free_printing
                  WHERE (student_order_free_printing.student_order_id = o.id)), (0)::bigint)) AS ordered,
            ((COALESCE(( SELECT sum(sci.quantity) AS sum
                   FROM (public.student_cancellation_items sci
                     JOIN public.student_order_items soi ON ((soi.id = sci.student_order_item_id)))
                  WHERE (soi.student_order_id = o.id)), (0)::bigint) + COALESCE(( SELECT sum(fc.quantity) AS sum
                   FROM (public.student_free_print_cancellations fc
                     JOIN public.student_order_free_printing fp ON ((fp.id = fc.free_printing_item_id)))
                  WHERE (fp.student_order_id = o.id)), (0)::bigint)))::numeric AS cancelled) i)
     CROSS JOIN LATERAL ( SELECT COALESCE(sum(student_order_payments.amount), (0)::numeric) AS paid
           FROM public.student_order_payments
          WHERE (student_order_payments.student_order_id = o.id)) p)
     CROSS JOIN LATERAL ( SELECT COALESCE(sum(student_refunds.amount), (0)::numeric) AS refunded
           FROM public.student_refunds
          WHERE (student_refunds.student_order_id = o.id)) r)
     CROSS JOIN LATERAL ( SELECT (COALESCE(( SELECT sum(sd.quantity) AS sum
                   FROM (public.student_deliveries sd
                     JOIN public.student_order_items soi ON ((soi.id = sd.student_order_item_id)))
                  WHERE (soi.student_order_id = o.id)), (0)::bigint) + COALESCE(( SELECT sum(sfd.quantity) AS sum
                   FROM (public.student_free_print_deliveries sfd
                     JOIN public.student_order_free_printing fp ON ((fp.id = sfd.student_order_free_printing_id)))
                  WHERE (fp.student_order_id = o.id)), (0)::bigint)) AS delivered) d);


--
-- Name: v_teacher_order_debt; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_teacher_order_debt AS
 SELECT o.id AS order_id,
    o.teacher_id,
    i.total,
    COALESCE(p.paid, (0)::numeric) AS paid,
    (i.total - COALESCE(p.paid, (0)::numeric)) AS outstanding
   FROM ((public.teacher_orders o
     JOIN ( SELECT teacher_order_items.teacher_order_id,
            sum(((teacher_order_items.quantity)::numeric * teacher_order_items.unit_price)) AS total
           FROM public.teacher_order_items
          GROUP BY teacher_order_items.teacher_order_id) i ON ((i.teacher_order_id = o.id)))
     LEFT JOIN ( SELECT tp.teacher_order_id,
            sum(tp.amount) AS paid
           FROM (public.teacher_order_payments tp
             LEFT JOIN public.teacher_order_payment_reversals r ON ((r.allocation_id = tp.id)))
          WHERE (r.id IS NULL)
          GROUP BY tp.teacher_order_id) p ON ((p.teacher_order_id = o.id)))
  WHERE (o.status <> 'CANCELLED'::text);


--
-- Name: v_teacher_orders; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_teacher_orders AS
 SELECT o.id AS order_id,
    o.order_number,
    o.teacher_id,
    t.name AS teacher_name,
    o.status,
    o.created_at,
    o.updated_at,
    o.notes,
    o.created_by,
    COALESCE(i.total, (0)::numeric) AS total,
    COALESCE(p.paid, (0)::numeric) AS paid,
        CASE
            WHEN (o.status = 'CANCELLED'::text) THEN (0)::numeric
            ELSE GREATEST((COALESCE(i.total, (0)::numeric) - COALESCE(p.paid, (0)::numeric)), (0)::numeric)
        END AS outstanding,
        CASE
            WHEN (o.status = 'CANCELLED'::text) THEN 'CANCELLED'::text
            WHEN ((COALESCE(p.paid, (0)::numeric) >= COALESCE(i.total, (0)::numeric)) AND (COALESCE(i.total, (0)::numeric) > (0)::numeric)) THEN 'PAID'::text
            WHEN (COALESCE(p.paid, (0)::numeric) > (0)::numeric) THEN 'PARTIAL'::text
            ELSE 'UNPAID'::text
        END AS payment_status,
    o.invoice_number,
    o.due_date,
    o.delivery_status,
    o.fulfillment_notes,
    o.telegram_notification_attempted_at,
    o.telegram_notification_sent_at,
    o.telegram_notification_error
   FROM (((public.teacher_orders o
     JOIN public.teachers t ON ((t.id = o.teacher_id)))
     LEFT JOIN ( SELECT teacher_order_items.teacher_order_id,
            sum(((teacher_order_items.quantity)::numeric * teacher_order_items.unit_price)) AS total
           FROM public.teacher_order_items
          GROUP BY teacher_order_items.teacher_order_id) i ON ((i.teacher_order_id = o.id)))
     LEFT JOIN ( SELECT tp.teacher_order_id,
            sum(tp.amount) AS paid
           FROM (public.teacher_order_payments tp
             LEFT JOIN public.teacher_order_payment_reversals r ON ((r.allocation_id = tp.id)))
          WHERE (r.id IS NULL)
          GROUP BY tp.teacher_order_id) p ON ((p.teacher_order_id = o.id)));


--
-- Name: v_teacher_payments; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_teacher_payments AS
 SELECT x.id,
    a.teacher_id,
    t.name AS teacher_name,
    x.amount,
    COALESCE(al.allocated, (0)::numeric) AS allocated,
    (x.amount - COALESCE(al.allocated, (0)::numeric)) AS unallocated,
        CASE
            WHEN (COALESCE(al.allocated, (0)::numeric) >= x.amount) THEN 'FULLY_ALLOCATED'::text
            WHEN (COALESCE(al.allocated, (0)::numeric) > (0)::numeric) THEN 'PARTIAL'::text
            ELSE 'UNALLOCATED'::text
        END AS allocation_status,
    x.payment_method,
    x.reference_number,
    x.notes,
    x.created_by,
    x.occurred_at,
    x.created_at
   FROM (((public.account_transactions x
     JOIN public.teacher_accounts a ON ((a.id = x.account_id)))
     JOIN public.teachers t ON ((t.id = a.teacher_id)))
     LEFT JOIN ( SELECT tp.account_transaction_id,
            sum(tp.amount) AS allocated
           FROM (public.teacher_order_payments tp
             LEFT JOIN public.teacher_order_payment_reversals r ON ((r.allocation_id = tp.id)))
          WHERE (r.id IS NULL)
          GROUP BY tp.account_transaction_id) al ON ((al.account_transaction_id = x.id)))
  WHERE (x.transaction_type = 'TEACHER_PAYMENT'::text);


--
-- Name: v_teacher_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_teacher_summary AS
 SELECT id AS teacher_id,
    ( SELECT COALESCE(sum(d.outstanding), (0)::numeric) AS "coalesce"
           FROM public.v_teacher_order_debt d
          WHERE (d.teacher_id = t.id)) AS order_debt,
    ( SELECT COALESCE(sum(x.balance_effect), (0)::numeric) AS "coalesce"
           FROM (public.account_transactions x
             JOIN public.teacher_accounts a ON ((a.id = x.account_id)))
          WHERE (a.teacher_id = t.id)) AS cash_balance,
    ( SELECT COALESCE(sum(c.net), (0)::numeric) AS "coalesce"
           FROM public.v_commissions c
          WHERE ((c.teacher_id = t.id) AND (c.status = 'PENDING'::text))) AS pending_commission,
    ( SELECT COALESCE(sum(vp.unallocated), (0)::numeric) AS "coalesce"
           FROM public.v_teacher_payments vp
          WHERE (vp.teacher_id = t.id)) AS unallocated_payments,
    ( SELECT COALESCE(sum(c.net), (0)::numeric) AS "coalesce"
           FROM public.v_commissions c
          WHERE ((c.teacher_id = t.id) AND (c.status = 'CREDITED'::text))) AS credited_commission,
    ( SELECT COALESCE(sum(vr.due), (0)::numeric) AS "coalesce"
           FROM public.v_recoveries vr
          WHERE (vr.teacher_id = t.id)) AS recovery_due,
    ( SELECT COALESCE(sum(c.net), (0)::numeric) AS "coalesce"
           FROM public.v_commissions c
          WHERE ((c.teacher_id = t.id) AND (c.status = 'CONFIRMED'::text))) AS confirmed_commission
   FROM public.teachers t;


--
-- Name: account_transactions account_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_transactions
    ADD CONSTRAINT account_transactions_pkey PRIMARY KEY (id);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_pkey PRIMARY KEY (id);


--
-- Name: commission_recoveries commission_recoveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_recoveries
    ADD CONSTRAINT commission_recoveries_pkey PRIMARY KEY (id);


--
-- Name: commission_recoveries commission_recoveries_reversal_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_recoveries
    ADD CONSTRAINT commission_recoveries_reversal_id_key UNIQUE (reversal_id);


--
-- Name: commission_reversals commission_reversals_cancellation_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_reversals
    ADD CONSTRAINT commission_reversals_cancellation_item_id_key UNIQUE (cancellation_item_id);


--
-- Name: commission_reversals commission_reversals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_reversals
    ADD CONSTRAINT commission_reversals_pkey PRIMARY KEY (id);


--
-- Name: free_print_requests free_print_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.free_print_requests
    ADD CONSTRAINT free_print_requests_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (key);


--
-- Name: logs logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.logs
    ADD CONSTRAINT logs_pkey PRIMARY KEY (id);


--
-- Name: recovery_settlements recovery_settlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_settlements
    ADD CONSTRAINT recovery_settlements_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);


--
-- Name: student_cancellation_items student_cancellation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_cancellation_items
    ADD CONSTRAINT student_cancellation_items_pkey PRIMARY KEY (id);


--
-- Name: student_cancellations student_cancellations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_cancellations
    ADD CONSTRAINT student_cancellations_pkey PRIMARY KEY (id);


--
-- Name: student_deliveries student_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_deliveries
    ADD CONSTRAINT student_deliveries_pkey PRIMARY KEY (id);


--
-- Name: student_free_print_cancellations student_free_print_cancellati_cancellation_id_free_printing_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_cancellations
    ADD CONSTRAINT student_free_print_cancellati_cancellation_id_free_printing_key UNIQUE (cancellation_id, free_printing_item_id);


--
-- Name: student_free_print_cancellations student_free_print_cancellations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_cancellations
    ADD CONSTRAINT student_free_print_cancellations_pkey PRIMARY KEY (id);


--
-- Name: student_free_print_deliveries student_free_print_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_deliveries
    ADD CONSTRAINT student_free_print_deliveries_pkey PRIMARY KEY (id);


--
-- Name: student_order_free_printing student_order_free_printing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_free_printing
    ADD CONSTRAINT student_order_free_printing_pkey PRIMARY KEY (id);


--
-- Name: student_order_items student_order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_items
    ADD CONSTRAINT student_order_items_pkey PRIMARY KEY (id);


--
-- Name: student_order_payments student_order_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_payments
    ADD CONSTRAINT student_order_payments_pkey PRIMARY KEY (id);


--
-- Name: student_orders student_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_orders
    ADD CONSTRAINT student_orders_pkey PRIMARY KEY (id);


--
-- Name: student_refunds student_refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_refunds
    ADD CONSTRAINT student_refunds_pkey PRIMARY KEY (id);


--
-- Name: teacher_accounts teacher_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_accounts
    ADD CONSTRAINT teacher_accounts_pkey PRIMARY KEY (id);


--
-- Name: teacher_accounts teacher_accounts_teacher_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_accounts
    ADD CONSTRAINT teacher_accounts_teacher_id_key UNIQUE (teacher_id);


--
-- Name: teacher_books teacher_books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_books
    ADD CONSTRAINT teacher_books_pkey PRIMARY KEY (id);


--
-- Name: teacher_books teacher_books_teacher_book_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_books
    ADD CONSTRAINT teacher_books_teacher_book_unique UNIQUE (teacher_id, book_id);


--
-- Name: teacher_commissions teacher_commissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_commissions
    ADD CONSTRAINT teacher_commissions_pkey PRIMARY KEY (id);


--
-- Name: teacher_commissions teacher_commissions_student_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_commissions
    ADD CONSTRAINT teacher_commissions_student_order_item_id_key UNIQUE (student_order_item_id);


--
-- Name: teacher_order_items teacher_order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_items
    ADD CONSTRAINT teacher_order_items_pkey PRIMARY KEY (id);


--
-- Name: teacher_order_payment_reversals teacher_order_payment_reversals_allocation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payment_reversals
    ADD CONSTRAINT teacher_order_payment_reversals_allocation_id_key UNIQUE (allocation_id);


--
-- Name: teacher_order_payment_reversals teacher_order_payment_reversals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payment_reversals
    ADD CONSTRAINT teacher_order_payment_reversals_pkey PRIMARY KEY (id);


--
-- Name: teacher_order_payments teacher_order_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payments
    ADD CONSTRAINT teacher_order_payments_pkey PRIMARY KEY (id);


--
-- Name: teacher_orders teacher_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_orders
    ADD CONSTRAINT teacher_orders_pkey PRIMARY KEY (id);


--
-- Name: teachers teachers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teachers
    ADD CONSTRAINT teachers_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: account_tx_unique_cash_reversal; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX account_tx_unique_cash_reversal ON public.account_transactions USING btree (reverses_transaction_id) WHERE ((reverses_transaction_id IS NOT NULL) AND (transaction_type = ANY (ARRAY['DEPOSIT'::text, 'WITHDRAWAL'::text])));


--
-- Name: idx_account_transactions_account_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_account_transactions_account_occurred ON public.account_transactions USING btree (account_id, occurred_at, id);


--
-- Name: idx_account_tx_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_account_tx_account ON public.account_transactions USING btree (account_id, occurred_at DESC);


--
-- Name: idx_account_tx_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_account_tx_type ON public.account_transactions USING btree (transaction_type);


--
-- Name: idx_books_owner_stage_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_owner_stage_grade ON public.books USING btree (owner_teacher_id, educational_stage, grade_year);


--
-- Name: idx_books_owner_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_owner_teacher ON public.books USING btree (owner_teacher_id);


--
-- Name: idx_books_stage_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_stage_grade ON public.books USING btree (educational_stage, grade_year);


--
-- Name: idx_books_student_booklet_catalog; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_student_booklet_catalog ON public.books USING btree (owner_teacher_id, educational_stage, grade_year, title) WHERE (is_active AND (booklet_kind = 'TEACHER_BOOKLET'::text));


--
-- Name: idx_books_student_external_catalog; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_student_external_catalog ON public.books USING btree (educational_stage, grade_year, subject_name, title) WHERE (is_active AND (booklet_kind = 'EXTERNAL'::text) AND (owner_teacher_id IS NULL));


--
-- Name: idx_logs_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_logs_created ON public.logs USING btree (created_at DESC);


--
-- Name: idx_logs_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_logs_event ON public.logs USING btree (event_type);


--
-- Name: idx_logs_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_logs_teacher ON public.logs USING btree (teacher_id);


--
-- Name: idx_student_deliveries_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_deliveries_item ON public.student_deliveries USING btree (student_order_item_id);


--
-- Name: idx_student_free_print_cancellations_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_free_print_cancellations_item ON public.student_free_print_cancellations USING btree (free_printing_item_id);


--
-- Name: idx_student_free_print_deliveries_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_free_print_deliveries_item ON public.student_free_print_deliveries USING btree (student_order_free_printing_id);


--
-- Name: idx_student_free_print_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_free_print_order ON public.student_order_free_printing USING btree (student_order_id);


--
-- Name: idx_student_order_items_item_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_order_items_item_type ON public.student_order_items USING btree (student_order_id, item_type, id);


--
-- Name: idx_student_order_items_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_order_items_order ON public.student_order_items USING btree (student_order_id);


--
-- Name: idx_student_order_items_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_order_items_teacher ON public.student_order_items USING btree (teacher_id);


--
-- Name: idx_student_order_payments_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_order_payments_order ON public.student_order_payments USING btree (student_order_id);


--
-- Name: idx_student_orders_delivery_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_orders_delivery_date ON public.student_orders USING btree (delivery_date);


--
-- Name: idx_student_orders_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_orders_invoice ON public.student_orders USING btree (invoice_number);


--
-- Name: idx_student_orders_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_orders_teacher ON public.student_orders USING btree (teacher_id, created_at DESC);


--
-- Name: idx_teacher_commissions_teacher_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_commissions_teacher_status ON public.teacher_commissions USING btree (teacher_id, status);


--
-- Name: idx_teacher_order_items_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_order_items_order ON public.teacher_order_items USING btree (teacher_order_id);


--
-- Name: idx_teacher_order_payments_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_order_payments_order ON public.teacher_order_payments USING btree (teacher_order_id);


--
-- Name: idx_teacher_order_payments_order_allocated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_order_payments_order_allocated ON public.teacher_order_payments USING btree (teacher_order_id, allocated_at, id);


--
-- Name: idx_teacher_order_payments_tx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_order_payments_tx ON public.teacher_order_payments USING btree (account_transaction_id);


--
-- Name: idx_teacher_orders_due_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_orders_due_date ON public.teacher_orders USING btree (due_date);


--
-- Name: idx_teacher_orders_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_orders_invoice ON public.teacher_orders USING btree (invoice_number);


--
-- Name: idx_teacher_orders_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_orders_status ON public.teacher_orders USING btree (status);


--
-- Name: idx_teacher_orders_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_orders_teacher ON public.teacher_orders USING btree (teacher_id, created_at DESC);


--
-- Name: idx_teacher_orders_teacher_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_orders_teacher_created ON public.teacher_orders USING btree (teacher_id, created_at, id);


--
-- Name: idx_users_teacher_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_teacher_id ON public.users USING btree (teacher_id);


--
-- Name: student_order_invoice_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX student_order_invoice_unique ON public.student_orders USING btree (invoice_number) WHERE (invoice_number IS NOT NULL);


--
-- Name: teacher_order_invoice_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teacher_order_invoice_unique ON public.teacher_orders USING btree (invoice_number) WHERE (invoice_number IS NOT NULL);


--
-- Name: student_order_items commission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER commission AFTER INSERT ON public.student_order_items FOR EACH ROW EXECUTE FUNCTION public.add_commission();


--
-- Name: teacher_commissions final; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER final BEFORE DELETE OR UPDATE ON public.teacher_commissions FOR EACH ROW WHEN ((old.status = 'CREDITED'::text)) EXECUTE FUNCTION public.immutable();


--
-- Name: recovery_settlements g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE INSERT ON public.recovery_settlements FOR EACH ROW EXECUTE FUNCTION public.guard_settlement();


--
-- Name: student_cancellation_items g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE INSERT ON public.student_cancellation_items FOR EACH ROW EXECUTE FUNCTION public.guard_delivery();


--
-- Name: student_deliveries g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE INSERT ON public.student_deliveries FOR EACH ROW EXECUTE FUNCTION public.guard_delivery();


--
-- Name: student_refunds g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE INSERT ON public.student_refunds FOR EACH ROW EXECUTE FUNCTION public.guard_refund();


--
-- Name: teacher_order_payment_reversals g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE INSERT ON public.teacher_order_payment_reversals FOR EACH ROW EXECUTE FUNCTION public.guard_allocation_reversal();


--
-- Name: teacher_orders g; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER g BEFORE UPDATE ON public.teacher_orders FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_cancel();


--
-- Name: student_free_print_cancellations guard_free_print_cancellation_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER guard_free_print_cancellation_trigger BEFORE INSERT ON public.student_free_print_cancellations FOR EACH ROW EXECUTE FUNCTION public.guard_free_print_cancellation();


--
-- Name: student_free_print_deliveries guard_free_print_delivery_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER guard_free_print_delivery_trigger BEFORE INSERT ON public.student_free_print_deliveries FOR EACH ROW EXECUTE FUNCTION public.guard_free_print_delivery();


--
-- Name: account_transactions no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.account_transactions FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: commission_recoveries no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.commission_recoveries FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: commission_reversals no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.commission_reversals FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: logs no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.logs FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: recovery_settlements no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.recovery_settlements FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_cancellation_items no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_cancellation_items FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_cancellations no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_cancellations FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_deliveries no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_deliveries FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_order_items no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_order_items FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_order_payments no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_order_payments FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_refunds no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.student_refunds FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: teacher_order_items no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.teacher_order_items FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_order_item_delivery();


--
-- Name: teacher_order_payment_reversals no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.teacher_order_payment_reversals FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: teacher_order_payments no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER no_change BEFORE DELETE OR UPDATE ON public.teacher_order_payments FOR EACH ROW EXECUTE FUNCTION public.immutable();


--
-- Name: student_cancellation_items r; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER r AFTER INSERT ON public.student_cancellation_items FOR EACH ROW EXECUTE FUNCTION public.reverse_commission();


--
-- Name: account_transactions t; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t BEFORE INSERT ON public.account_transactions FOR EACH ROW EXECUTE FUNCTION public.guard_ledger();


--
-- Name: student_order_payments t; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t BEFORE INSERT ON public.student_order_payments FOR EACH ROW EXECUTE FUNCTION public.guard_student_payment();


--
-- Name: teacher_order_payments t; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t BEFORE INSERT ON public.teacher_order_payments FOR EACH ROW EXECUTE FUNCTION public.guard_allocation();


--
-- Name: account_transactions account_transactions_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_transactions
    ADD CONSTRAINT account_transactions_account_fk FOREIGN KEY (account_id) REFERENCES public.teacher_accounts(id);


--
-- Name: account_transactions account_transactions_reversal_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_transactions
    ADD CONSTRAINT account_transactions_reversal_fk FOREIGN KEY (reverses_transaction_id) REFERENCES public.account_transactions(id);


--
-- Name: books books_owner_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_owner_teacher_id_fkey FOREIGN KEY (owner_teacher_id) REFERENCES public.teachers(id);


--
-- Name: commission_recoveries commission_recoveries_reversal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_recoveries
    ADD CONSTRAINT commission_recoveries_reversal_id_fkey FOREIGN KEY (reversal_id) REFERENCES public.commission_reversals(id);


--
-- Name: commission_recoveries commission_recoveries_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_recoveries
    ADD CONSTRAINT commission_recoveries_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: commission_reversals commission_reversals_account_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_reversals
    ADD CONSTRAINT commission_reversals_account_transaction_id_fkey FOREIGN KEY (account_transaction_id) REFERENCES public.account_transactions(id);


--
-- Name: commission_reversals commission_reversals_cancellation_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_reversals
    ADD CONSTRAINT commission_reversals_cancellation_item_id_fkey FOREIGN KEY (cancellation_item_id) REFERENCES public.student_cancellation_items(id);


--
-- Name: commission_reversals commission_reversals_commission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_reversals
    ADD CONSTRAINT commission_reversals_commission_id_fkey FOREIGN KEY (commission_id) REFERENCES public.teacher_commissions(id);


--
-- Name: free_print_requests free_print_requests_student_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.free_print_requests
    ADD CONSTRAINT free_print_requests_student_order_id_fkey FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: logs logs_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.logs
    ADD CONSTRAINT logs_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: recovery_settlements recovery_settlements_account_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_settlements
    ADD CONSTRAINT recovery_settlements_account_transaction_id_fkey FOREIGN KEY (account_transaction_id) REFERENCES public.account_transactions(id);


--
-- Name: recovery_settlements recovery_settlements_recovery_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_settlements
    ADD CONSTRAINT recovery_settlements_recovery_id_fkey FOREIGN KEY (recovery_id) REFERENCES public.commission_recoveries(id);


--
-- Name: student_cancellation_items student_cancellation_items_cancellation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_cancellation_items
    ADD CONSTRAINT student_cancellation_items_cancellation_id_fkey FOREIGN KEY (cancellation_id) REFERENCES public.student_cancellations(id);


--
-- Name: student_cancellation_items student_cancellation_items_student_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_cancellation_items
    ADD CONSTRAINT student_cancellation_items_student_order_item_id_fkey FOREIGN KEY (student_order_item_id) REFERENCES public.student_order_items(id);


--
-- Name: student_cancellations student_cancellations_student_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_cancellations
    ADD CONSTRAINT student_cancellations_student_order_id_fkey FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: student_deliveries student_deliveries_student_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_deliveries
    ADD CONSTRAINT student_deliveries_student_order_item_id_fkey FOREIGN KEY (student_order_item_id) REFERENCES public.student_order_items(id);


--
-- Name: student_free_print_cancellations student_free_print_cancellations_cancellation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_cancellations
    ADD CONSTRAINT student_free_print_cancellations_cancellation_id_fkey FOREIGN KEY (cancellation_id) REFERENCES public.student_cancellations(id);


--
-- Name: student_free_print_cancellations student_free_print_cancellations_free_printing_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_cancellations
    ADD CONSTRAINT student_free_print_cancellations_free_printing_item_id_fkey FOREIGN KEY (free_printing_item_id) REFERENCES public.student_order_free_printing(id);


--
-- Name: student_free_print_deliveries student_free_print_deliveries_student_order_free_printing__fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_free_print_deliveries
    ADD CONSTRAINT student_free_print_deliveries_student_order_free_printing__fkey FOREIGN KEY (student_order_free_printing_id) REFERENCES public.student_order_free_printing(id);


--
-- Name: student_order_free_printing student_order_free_printing_student_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_free_printing
    ADD CONSTRAINT student_order_free_printing_student_order_id_fkey FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: student_order_items student_order_items_book_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_items
    ADD CONSTRAINT student_order_items_book_fk FOREIGN KEY (book_id) REFERENCES public.books(id);


--
-- Name: student_order_items student_order_items_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_items
    ADD CONSTRAINT student_order_items_order_fk FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: student_order_items student_order_items_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_items
    ADD CONSTRAINT student_order_items_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: student_order_payments student_order_payments_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_order_payments
    ADD CONSTRAINT student_order_payments_order_fk FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: student_orders student_orders_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_orders
    ADD CONSTRAINT student_orders_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: student_refunds student_refunds_student_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_refunds
    ADD CONSTRAINT student_refunds_student_order_id_fkey FOREIGN KEY (student_order_id) REFERENCES public.student_orders(id);


--
-- Name: teacher_accounts teacher_accounts_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_accounts
    ADD CONSTRAINT teacher_accounts_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: teacher_books teacher_books_book_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_books
    ADD CONSTRAINT teacher_books_book_fk FOREIGN KEY (book_id) REFERENCES public.books(id);


--
-- Name: teacher_books teacher_books_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_books
    ADD CONSTRAINT teacher_books_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: teacher_commissions teacher_commissions_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_commissions
    ADD CONSTRAINT teacher_commissions_item_fk FOREIGN KEY (student_order_item_id) REFERENCES public.student_order_items(id);


--
-- Name: teacher_commissions teacher_commissions_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_commissions
    ADD CONSTRAINT teacher_commissions_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: teacher_commissions teacher_commissions_transaction_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_commissions
    ADD CONSTRAINT teacher_commissions_transaction_fk FOREIGN KEY (credited_transaction_id) REFERENCES public.account_transactions(id);


--
-- Name: teacher_order_items teacher_order_items_book_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_items
    ADD CONSTRAINT teacher_order_items_book_fk FOREIGN KEY (book_id) REFERENCES public.books(id);


--
-- Name: teacher_order_items teacher_order_items_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_items
    ADD CONSTRAINT teacher_order_items_order_fk FOREIGN KEY (teacher_order_id) REFERENCES public.teacher_orders(id);


--
-- Name: teacher_order_payment_reversals teacher_order_payment_reversals_allocation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payment_reversals
    ADD CONSTRAINT teacher_order_payment_reversals_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES public.teacher_order_payments(id);


--
-- Name: teacher_order_payments teacher_order_payments_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payments
    ADD CONSTRAINT teacher_order_payments_order_fk FOREIGN KEY (teacher_order_id) REFERENCES public.teacher_orders(id);


--
-- Name: teacher_order_payments teacher_order_payments_transaction_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_order_payments
    ADD CONSTRAINT teacher_order_payments_transaction_fk FOREIGN KEY (account_transaction_id) REFERENCES public.account_transactions(id);


--
-- Name: teacher_orders teacher_orders_teacher_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_orders
    ADD CONSTRAINT teacher_orders_teacher_fk FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- Name: users users_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.teachers(id);


--
-- PostgreSQL database dump complete
--

-- Required application configuration
INSERT INTO public.settings (key, value, description) VALUES
  ('app_name', 'مكتبة كيان', 'Display name of the library'),
  ('currency', 'EGP', 'Default currency code'),
  ('free_print_unit_price', '', 'Independent free-print price per sheet; blank means not configured');


CREATE EXTENSION IF NOT EXISTS pgcrypto;

INSERT INTO public.users (
    username,
    password_hash,
    role,
    is_active,
    display_name
)
VALUES (
    'arcagency',
    crypt('As20052006', gen_salt('bf', 12)),
    'owner',
    true,
    'ARC Agency'
);