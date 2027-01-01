-- Migration 001: Datenmodell Ohana, Version 1 (docs/auftraege/001.md).
-- Ausführen als Owner-Rolle durch Claude, zuerst auf `ci`, nach dem Merge auf `production`.
-- Die Login-Rolle app_user existiert bereits (ohne BYPASSRLS).
--
-- Grundsätze:
-- * Jede Tabelle hat RLS (ENABLE + FORCE). Ohne aktive Person zur User-ID in app.user_id ist keine Zeile sichtbar.
-- * Geld (expenses, shares, settlements, transfers) schreibt die App nur über die Funktionen unten.
--   Sie prüfen Rechte und Beträge in der Datenbank, app_user hat auf diese Tabellen nur Leserechte.
-- * Beträge sind ganze Cent.
-- * Fehler für die Oberfläche beginnen mit „OHANA:“ und einem festen Schlüssel (lib/errors.ts).

CREATE TABLE families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES families (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  kind text NOT NULL CHECK (kind IN ('mann', 'frau', 'kind')),
  user_id text UNIQUE CHECK (user_id <> ''),
  has_login boolean GENERATED ALWAYS AS (user_id IS NOT NULL) STORED,
  is_admin boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  removed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT persons_child_no_login CHECK (kind <> 'kind' OR user_id IS NULL)
);
CREATE INDEX persons_family ON persons (family_id);

-- Wer fragt? SECURITY DEFINER, damit die Policies auf persons nicht auf sich selbst zeigen.
CREATE FUNCTION app_person() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM persons WHERE user_id = nullif(current_setting('app.user_id', true), '') AND active AND NOT removed
$$;
CREATE FUNCTION app_family() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT family_id FROM persons WHERE id = app_person()
$$;
CREATE FUNCTION app_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT is_admin FROM persons WHERE id = app_person()), false)
$$;
-- Für wen darf ich antworten? Für die eigene Familie; die Verwaltung für alle.
CREATE FUNCTION app_answers_for(p_person uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_person() IS NOT NULL AND (app_admin() OR EXISTS (SELECT 1 FROM persons WHERE id = p_person AND family_id = app_family()))
$$;

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  starts_on date,
  starts_at time,
  place text NOT NULL DEFAULT '' CHECK (char_length(place) <= 120),
  address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
  meeting text NOT NULL DEFAULT '' CHECK (char_length(meeting) <= 200),
  link text NOT NULL DEFAULT '' CHECK (link = '' OR (link ~ '^https?://' AND char_length(link) <= 500)),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  audience text NOT NULL DEFAULT 'alle' CHECK (audience IN ('alle', 'maenner', 'frauen', 'erwachsene', 'auswahl')),
  separate boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL DEFAULT app_person() REFERENCES persons (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT events_time_needs_date CHECK (starts_at IS NULL OR starts_on IS NOT NULL)
);

-- Nur für audience = 'auswahl'.
CREATE TABLE event_people (
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons (id),
  PRIMARY KEY (event_id, person_id)
);

CREATE TABLE responses (
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons (id),
  status text NOT NULL CHECK (status IN ('ja', 'nein')),
  PRIMARY KEY (event_id, person_id)
);

CREATE TABLE guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  family_id uuid NOT NULL REFERENCES families (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  deleted_at timestamptz
);

CREATE TABLE date_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  day date NOT NULL,
  at time,
  UNIQUE NULLS NOT DISTINCT (event_id, day, at)
);
CREATE TABLE votes (
  option_id uuid NOT NULL REFERENCES date_options (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons (id),
  vote text NOT NULL CHECK (vote IN ('ja', 'vielleicht', 'nein')),
  PRIMARY KEY (option_id, person_id)
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  qty integer NOT NULL DEFAULT 1 CHECK (qty BETWEEN 1 AND 999),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE TABLE task_claims (
  task_id uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons (id),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 999),
  PRIMARY KEY (task_id, person_id)
);

CREATE TABLE settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL = laufender Saldo, sonst das getrennt abgerechnete Event.
  event_id uuid REFERENCES events (id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES persons (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE TABLE transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES settlements (id) ON DELETE CASCADE,
  from_family uuid NOT NULL REFERENCES families (id),
  to_family uuid NOT NULL REFERENCES families (id),
  cents bigint NOT NULL CHECK (cents > 0),
  received_at timestamptz,
  received_by uuid REFERENCES persons (id),
  CHECK (from_family <> to_family)
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  mode text NOT NULL CHECK (mode IN ('familie', 'person', 'menge')),
  payer_family uuid NOT NULL REFERENCES families (id),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 10000000),
  unit_cents bigint,
  qty integer,
  -- Personen und Gäste, nach denen aufgeteilt wurde (nur mode = 'person').
  participants uuid[] NOT NULL DEFAULT '{}',
  created_by uuid NOT NULL REFERENCES persons (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT expenses_menge CHECK (
    (mode = 'menge' AND unit_cents IS NOT NULL AND qty IS NOT NULL AND unit_cents > 0 AND qty BETWEEN 1 AND 999 AND amount_cents = unit_cents * qty)
    OR (mode <> 'menge' AND unit_cents IS NULL AND qty IS NULL)
  )
);
CREATE INDEX expenses_event ON expenses (event_id);

-- Anteil einer Familie. Offen = weder abgehakt noch in einer Abrechnung.
CREATE TABLE shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id uuid NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  family_id uuid NOT NULL REFERENCES families (id),
  qty integer CHECK (qty > 0),
  cents bigint NOT NULL CHECK (cents >= 0),
  paid_at timestamptz,
  paid_by uuid REFERENCES persons (id),
  settlement_id uuid REFERENCES settlements (id),
  CONSTRAINT shares_one_way CHECK (paid_at IS NULL OR settlement_id IS NULL)
);
CREATE INDEX shares_expense ON shares (expense_id);
CREATE INDEX shares_settlement ON shares (settlement_id);

CREATE TABLE activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL DEFAULT app_person() REFERENCES persons (id),
  event_id uuid REFERENCES events (id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300)
);
CREATE INDEX activity_event ON activity (event_id);

-- ---------------------------------------------------------------- Regeln

CREATE FUNCTION fail(p_key text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'OHANA:%', p_key USING ERRCODE = 'P0001';
END $$;

-- Eine Sperre für alles, was Geld ändert oder davon abhängt (bis Transaktionsende). Abrechnen, Ändern und Abhaken laufen
-- dadurch nacheinander; jede Funktion prüft den Stand erst, nachdem sie die Sperre hat. Bei sechs Familien kostet das nichts.
CREATE FUNCTION lock_money() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_person() IS NULL THEN PERFORM fail('KEIN_ZUGANG'); END IF;
  PERFORM pg_advisory_xact_lock(20270116);
END $$;

-- Nie mehr übernehmen als gebraucht wird, auch bei gleichzeitigem Tippen (Zeilensperre auf der Aufgabe).
CREATE FUNCTION check_task_claim() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_qty integer; v_taken integer;
BEGIN
  SELECT qty INTO v_qty FROM tasks WHERE id = NEW.task_id AND deleted_at IS NULL FOR UPDATE;
  IF v_qty IS NULL THEN PERFORM fail('WEG'); END IF;
  SELECT coalesce(sum(qty), 0) INTO v_taken FROM task_claims WHERE task_id = NEW.task_id AND person_id <> NEW.person_id;
  IF v_taken + NEW.qty > v_qty THEN PERFORM fail('NICHT_GENUG'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER task_claims_check BEFORE INSERT OR UPDATE ON task_claims FOR EACH ROW EXECUTE FUNCTION check_task_claim();

CREATE FUNCTION check_event_update() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at AND NEW.separate = OLD.separate THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(20270116); -- wie lock_money, aber auch für die Wartung durch die Owner-Rolle
  -- Kein Event löschen, an dem noch Geld hängt.
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND event_has_open_money(OLD.id) THEN
    PERFORM fail('NOCH_OFFEN');
  END IF;
  -- Kein Wechsel zwischen laufendem und getrenntem Saldo, sobald Anteile dieses Events in einer Abrechnung stecken,
  -- auch in einer fertigen: Ein zurückgenommener Haken stünde sonst im falschen Saldo.
  IF NEW.separate <> OLD.separate AND EXISTS (
    SELECT 1 FROM expenses e JOIN shares s ON s.expense_id = e.id
    WHERE e.event_id = OLD.id AND s.settlement_id IS NOT NULL
  ) THEN
    PERFORM fail('SCHON_ABGERECHNET');
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION event_has_open_money(p_event uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM expenses e JOIN shares s ON s.expense_id = e.id
    WHERE e.event_id = p_event AND e.deleted_at IS NULL AND s.family_id <> e.payer_family AND s.paid_at IS NULL
      AND (s.settlement_id IS NULL OR EXISTS (
        SELECT 1 FROM transfers t WHERE t.settlement_id = s.settlement_id AND t.received_at IS NULL))
  )
$$;
CREATE TRIGGER events_check BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION check_event_update();

-- Termin festlegen: nur wer das Event angelegt hat (oder die Verwaltung). Stimmen werden zu Zu- und Absagen.
CREATE FUNCTION fix_date(p_option uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_opt date_options; v_event events;
BEGIN
  IF app_person() IS NULL THEN PERFORM fail('KEIN_ZUGANG'); END IF;
  SELECT * INTO v_opt FROM date_options WHERE id = p_option;
  SELECT * INTO v_event FROM events WHERE id = v_opt.event_id AND deleted_at IS NULL FOR UPDATE;
  IF v_event.id IS NULL THEN PERFORM fail('WEG'); END IF;
  IF v_event.created_by <> app_person() AND NOT app_admin() THEN PERFORM fail('KEIN_RECHT'); END IF;
  UPDATE events SET starts_on = v_opt.day, starts_at = v_opt.at WHERE id = v_event.id;
  INSERT INTO responses (event_id, person_id, status)
    SELECT v_event.id, person_id, vote FROM votes WHERE option_id = p_option AND vote IN ('ja', 'nein')
    ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION may_manage(p_expense expenses) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(p_expense.created_by = app_person() OR p_expense.payer_family = app_family() OR app_admin(), false)
$$;

-- Ausgabe anlegen oder ändern. Bei 'familie' und 'person' kommen die fertigen Anteile mit und müssen aufgehen;
-- bei 'menge' nimmt sich jede Familie ihre Anzahl selbst (set_quantity).
CREATE FUNCTION save_expense(
  p_new boolean, p_id uuid, p_event uuid, p_title text, p_mode text, p_payer uuid, p_amount bigint,
  p_unit bigint, p_qty integer, p_participants uuid[], p_families uuid[], p_cents bigint[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_old expenses; v_taken integer;
BEGIN
  PERFORM lock_money();
  PERFORM 1 FROM events WHERE id = p_event AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN PERFORM fail('WEG'); END IF;

  IF p_new THEN
    INSERT INTO expenses (id, event_id, title, mode, payer_family, amount_cents, unit_cents, qty, participants, created_by)
      VALUES (p_id, p_event, p_title, p_mode, p_payer, p_amount, p_unit, p_qty, p_participants, app_person());
  ELSE
    SELECT * INTO v_old FROM expenses WHERE id = p_id AND event_id = p_event AND deleted_at IS NULL FOR UPDATE;
    IF v_old.id IS NULL THEN PERFORM fail('WEG'); END IF;
    IF NOT may_manage(v_old) THEN PERFORM fail('KEIN_RECHT'); END IF;
    IF EXISTS (SELECT 1 FROM shares WHERE expense_id = p_id AND (paid_at IS NOT NULL OR settlement_id IS NOT NULL)) THEN
      PERFORM fail('SCHON_BEZAHLT');
    END IF;
    UPDATE expenses SET title = p_title, mode = p_mode, payer_family = p_payer, amount_cents = p_amount,
      unit_cents = p_unit, qty = p_qty, participants = p_participants WHERE id = p_id;
    IF p_mode = 'menge' AND v_old.mode = 'menge' THEN
      SELECT coalesce(sum(qty), 0) INTO v_taken FROM shares WHERE expense_id = p_id;
      IF v_taken > p_qty THEN PERFORM fail('NICHT_GENUG'); END IF;
      -- Neue Zeilen statt Änderung: eine Abrechnung mit altem Stand fällt so sicher auf (start_settlement).
      WITH alt AS (DELETE FROM shares WHERE expense_id = p_id RETURNING family_id, qty)
      INSERT INTO shares (expense_id, family_id, qty, cents) SELECT p_id, family_id, qty, qty * p_unit FROM alt;
    ELSE
      DELETE FROM shares WHERE expense_id = p_id;
    END IF;
  END IF;

  IF p_mode <> 'menge' THEN
    IF coalesce(cardinality(p_families), 0) = 0 OR cardinality(p_families) <> cardinality(p_cents)
      OR (SELECT count(DISTINCT f) FROM unnest(p_families) f) <> cardinality(p_families)
      OR (SELECT coalesce(sum(c), 0) FROM unnest(p_cents) c) <> p_amount
      OR EXISTS (SELECT 1 FROM unnest(p_cents) c WHERE c IS NULL OR c < 0)
    THEN PERFORM fail('SUMME'); END IF;
    INSERT INTO shares (expense_id, family_id, cents)
      SELECT p_id, f, c FROM unnest(p_families, p_cents) AS x (f, c);
  END IF;
END $$;

-- „Wir nehmen n Stück.“ Nie mehr als da ist.
CREATE FUNCTION set_quantity(p_expense uuid, p_family uuid, p_n integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_exp expenses; v_fixed integer; v_others integer;
BEGIN
  PERFORM lock_money();
  SELECT * INTO v_exp FROM expenses WHERE id = p_expense AND deleted_at IS NULL FOR UPDATE;
  IF v_exp.id IS NULL OR v_exp.mode <> 'menge' THEN PERFORM fail('WEG'); END IF;
  IF NOT EXISTS (SELECT 1 FROM events WHERE id = v_exp.event_id AND deleted_at IS NULL) THEN PERFORM fail('WEG'); END IF;
  IF p_family <> app_family() AND NOT may_manage(v_exp) THEN PERFORM fail('KEIN_RECHT'); END IF;
  IF p_n IS NULL OR p_n < 0 THEN PERFORM fail('SUMME'); END IF;
  SELECT coalesce(sum(qty) FILTER (WHERE family_id = p_family AND (paid_at IS NOT NULL OR settlement_id IS NOT NULL)), 0),
         coalesce(sum(qty) FILTER (WHERE family_id <> p_family), 0)
    INTO v_fixed, v_others FROM shares WHERE expense_id = p_expense;
  IF p_n < v_fixed THEN PERFORM fail('SCHON_BEZAHLT'); END IF;
  IF v_others + p_n > v_exp.qty THEN PERFORM fail('NICHT_GENUG'); END IF;
  DELETE FROM shares WHERE expense_id = p_expense AND family_id = p_family AND paid_at IS NULL AND settlement_id IS NULL;
  IF p_n > v_fixed THEN
    INSERT INTO shares (expense_id, family_id, qty, cents)
      VALUES (p_expense, p_family, p_n - v_fixed, (p_n - v_fixed) * v_exp.unit_cents);
  END IF;
END $$;

-- Weg 1: einzelnen Anteil abhaken. Nur wer die Auslage eingetragen hat oder die zahlende Familie, nie die eigene Schuld.
CREATE FUNCTION mark_share(p_share uuid, p_paid boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_exp expenses; v_share shares;
BEGIN
  PERFORM lock_money();
  SELECT e.* INTO v_exp FROM expenses e JOIN shares s ON s.expense_id = e.id JOIN events v ON v.id = e.event_id
    WHERE s.id = p_share AND e.deleted_at IS NULL AND v.deleted_at IS NULL FOR UPDATE OF e;
  SELECT * INTO v_share FROM shares WHERE id = p_share FOR UPDATE;
  IF v_exp.id IS NULL OR v_share.id IS NULL OR v_share.family_id = v_exp.payer_family THEN PERFORM fail('WEG'); END IF;
  IF v_exp.created_by <> app_person() AND v_exp.payer_family <> app_family() THEN PERFORM fail('KEIN_RECHT'); END IF;
  IF v_share.family_id = app_family() THEN PERFORM fail('NICHT_SELBST'); END IF;
  IF v_share.settlement_id IS NOT NULL THEN PERFORM fail('IN_ABRECHNUNG'); END IF;
  UPDATE shares SET paid_at = CASE WHEN p_paid THEN coalesce(paid_at, now()) END,
                    paid_by = CASE WHEN p_paid THEN coalesce(paid_by, app_person()) END
    WHERE id = p_share;
END $$;

CREATE FUNCTION trash_expense(p_expense uuid, p_trash boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_exp expenses;
BEGIN
  PERFORM lock_money();
  SELECT * INTO v_exp FROM expenses WHERE id = p_expense FOR UPDATE;
  IF v_exp.id IS NULL THEN PERFORM fail('WEG'); END IF;
  IF NOT may_manage(v_exp) THEN PERFORM fail('KEIN_RECHT'); END IF;
  IF p_trash AND EXISTS (SELECT 1 FROM shares WHERE expense_id = p_expense AND (paid_at IS NOT NULL OR settlement_id IS NOT NULL)) THEN
    PERFORM fail('SCHON_BEZAHLT');
  END IF;
  IF NOT p_trash THEN
    PERFORM 1 FROM events WHERE id = v_exp.event_id AND deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN PERFORM fail('WEG'); END IF;
  END IF;
  UPDATE expenses SET deleted_at = CASE WHEN p_trash THEN now() END WHERE id = p_expense;
END $$;

-- Weg 2: alle offenen Anteile bündeln. Die App schlägt die Zahlungen vor, die Datenbank prüft,
-- dass sie genau die offenen Anteile ausgleichen (sonst VERALTET: jemand war schneller).
CREATE FUNCTION start_settlement(p_event uuid, p_shares uuid[], p_from uuid[], p_to uuid[], p_cents bigint[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_open uuid[];
BEGIN
  PERFORM lock_money();
  IF EXISTS (
    SELECT 1 FROM settlements s JOIN transfers t ON t.settlement_id = s.id
    WHERE s.event_id IS NOT DISTINCT FROM p_event AND s.cancelled_at IS NULL AND t.received_at IS NULL
  ) THEN PERFORM fail('LAEUFT_SCHON'); END IF;

  SELECT array_agg(s.id ORDER BY s.id) INTO v_open
    FROM shares s JOIN expenses e ON e.id = s.expense_id JOIN events v ON v.id = e.event_id
    WHERE s.paid_at IS NULL AND s.settlement_id IS NULL AND s.family_id <> e.payer_family
      AND e.deleted_at IS NULL AND v.deleted_at IS NULL
      AND ((p_event IS NULL AND NOT v.separate) OR (v.id = p_event AND v.separate));
  IF v_open IS NULL THEN PERFORM fail('NICHTS_OFFEN'); END IF;
  IF v_open IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_shares) x) THEN PERFORM fail('VERALTET'); END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT s.family_id AS f, -s.cents AS c FROM shares s WHERE s.id = ANY (v_open)
      UNION ALL SELECT e.payer_family, s.cents FROM shares s JOIN expenses e ON e.id = s.expense_id WHERE s.id = ANY (v_open)
      UNION ALL SELECT f, c FROM unnest(p_from, p_cents) AS a (f, c)
      UNION ALL SELECT f, -c FROM unnest(p_to, p_cents) AS b (f, c)
    ) z GROUP BY f HAVING sum(c) <> 0 OR f IS NULL
  ) THEN PERFORM fail('VERALTET'); END IF;

  INSERT INTO settlements (event_id, created_by) VALUES (p_event, app_person()) RETURNING id INTO v_id;
  INSERT INTO transfers (settlement_id, from_family, to_family, cents)
    SELECT v_id, f, t, c FROM unnest(p_from, p_to, p_cents) AS x (f, t, c);
  UPDATE shares SET settlement_id = v_id WHERE id = ANY (v_open);
  RETURN v_id;
END $$;

-- Eingang abhaken: nur die Familie, die das Geld bekommt.
CREATE FUNCTION mark_transfer(p_transfer uuid, p_received boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_t transfers; v_s settlements;
BEGIN
  PERFORM lock_money();
  SELECT s.* INTO v_s FROM settlements s JOIN transfers t ON t.settlement_id = s.id WHERE t.id = p_transfer FOR UPDATE OF s;
  SELECT * INTO v_t FROM transfers WHERE id = p_transfer FOR UPDATE;
  IF v_t.id IS NULL OR v_s.cancelled_at IS NOT NULL THEN PERFORM fail('WEG'); END IF;
  IF v_t.to_family <> app_family() THEN PERFORM fail('KEIN_RECHT'); END IF;
  -- Getrenntes Event gelöscht oder nicht mehr getrennt: Eine wieder offene Zahlung wäre nirgends mehr zu sehen.
  IF NOT p_received AND v_s.event_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM events WHERE id = v_s.event_id AND deleted_at IS NULL AND separate)
  THEN PERFORM fail('WEG'); END IF;
  UPDATE transfers SET received_at = CASE WHEN p_received THEN coalesce(received_at, now()) END,
                       received_by = CASE WHEN p_received THEN coalesce(received_by, app_person()) END
    WHERE id = p_transfer;
END $$;

CREATE FUNCTION cancel_settlement(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_s settlements;
BEGIN
  PERFORM lock_money();
  SELECT * INTO v_s FROM settlements WHERE id = p_id AND cancelled_at IS NULL FOR UPDATE;
  IF v_s.id IS NULL THEN PERFORM fail('WEG'); END IF;
  IF v_s.created_by <> app_person() AND NOT app_admin() THEN PERFORM fail('KEIN_RECHT'); END IF;
  IF NOT EXISTS (SELECT 1 FROM transfers WHERE settlement_id = p_id)
    OR EXISTS (SELECT 1 FROM transfers WHERE settlement_id = p_id AND received_at IS NOT NULL)
  THEN PERFORM fail('SCHON_BEZAHLT'); END IF;
  UPDATE shares SET settlement_id = NULL WHERE settlement_id = p_id;
  DELETE FROM transfers WHERE settlement_id = p_id;
  UPDATE settlements SET cancelled_at = now() WHERE id = p_id;
END $$;

-- Aufräumen nach festen Fristen: Gelöschtes nach 30 Tagen, Events 12 Monate nach dem Termin, wenn alles ausgeglichen ist.
CREATE FUNCTION cleanup() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM lock_money();
  -- Gäste, nach denen eine Ausgabe aufgeteilt ist, bleiben: Sonst verschöbe ein späteres Ändern die Anteile.
  DELETE FROM guests g WHERE g.deleted_at < now() - interval '30 days'
    AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.event_id = g.event_id AND g.id = ANY (e.participants));
  DELETE FROM tasks WHERE deleted_at < now() - interval '30 days';
  DELETE FROM expenses WHERE deleted_at < now() - interval '30 days';
  DELETE FROM shares s USING expenses e, events v
    WHERE s.expense_id = e.id AND e.event_id = v.id AND event_expired(v);
  DELETE FROM events v WHERE event_expired(v);
  DELETE FROM settlements s WHERE s.created_at < now() - interval '12 months'
    AND NOT EXISTS (SELECT 1 FROM shares x WHERE x.settlement_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM transfers t WHERE t.settlement_id = s.id AND t.received_at IS NULL);
  DELETE FROM activity WHERE at < now() - interval '12 months';
END $$;

CREATE FUNCTION event_expired(v events) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT (coalesce(v.deleted_at < now() - interval '30 days', false)
      OR coalesce(v.starts_on, v.created_at::date) < (now() - interval '12 months')::date)
    AND NOT event_has_open_money(v.id)
$$;

-- ---------------------------------------------------------------- Rechte

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, app_user;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, app_user;
GRANT USAGE ON SCHEMA public TO app_user;

GRANT SELECT, INSERT (name, sort), UPDATE (name, sort) ON families TO app_user;
-- user_id ist nicht lesbar, is_admin nicht änderbar.
GRANT SELECT (id, family_id, name, kind, has_login, is_admin, active, removed),
      INSERT (family_id, name, kind), UPDATE (family_id, name, kind, user_id, active, removed) ON persons TO app_user;
GRANT SELECT,
      INSERT (id, title, starts_on, starts_at, place, address, meeting, link, note, audience, separate),
      UPDATE (title, starts_on, starts_at, place, address, meeting, link, note, audience, separate, deleted_at) ON events TO app_user;
GRANT SELECT, INSERT, DELETE ON event_people TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON responses, votes, task_claims TO app_user;
GRANT SELECT, INSERT (event_id, family_id, name), UPDATE (name, deleted_at) ON guests TO app_user;
GRANT SELECT, INSERT, DELETE ON date_options TO app_user;
GRANT SELECT, INSERT (event_id, title, qty), UPDATE (deleted_at) ON tasks TO app_user;
GRANT SELECT ON expenses, shares, settlements, transfers TO app_user;
GRANT SELECT, INSERT (event_id, text) ON activity TO app_user;
GRANT EXECUTE ON FUNCTION app_person(), app_family(), app_admin(), app_answers_for(uuid), lock_money(), fix_date(uuid),
  save_expense(boolean, uuid, uuid, text, text, uuid, bigint, bigint, integer, uuid[], uuid[], bigint[]),
  set_quantity(uuid, uuid, integer), mark_share(uuid, boolean), trash_expense(uuid, boolean),
  start_settlement(uuid, uuid[], uuid[], uuid[], bigint[]), mark_transfer(uuid, boolean), cancel_settlement(uuid), cleanup() TO app_user;

-- ---------------------------------------------------------------- Row-Level Security

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['families', 'persons', 'events', 'event_people', 'responses', 'guests', 'date_options', 'votes',
    'tasks', 'task_claims', 'settlements', 'transfers', 'expenses', 'shares', 'activity'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY lesen ON %I FOR SELECT TO app_user USING ((SELECT app_person()) IS NOT NULL)', t);
  END LOOP;
END $$;

CREATE POLICY anlegen ON families FOR INSERT TO app_user WITH CHECK (app_admin());
CREATE POLICY aendern ON families FOR UPDATE TO app_user USING (app_admin()) WITH CHECK (app_admin());
CREATE POLICY anlegen ON persons FOR INSERT TO app_user WITH CHECK (app_admin() AND NOT is_admin);
-- Die Verwaltung kann sich nicht selbst aussperren.
CREATE POLICY aendern ON persons FOR UPDATE TO app_user USING (app_admin())
  WITH CHECK (NOT is_admin OR (active AND NOT removed AND user_id IS NOT NULL));

CREATE POLICY anlegen ON events FOR INSERT TO app_user WITH CHECK (created_by = app_person());
CREATE POLICY aendern ON events FOR UPDATE TO app_user USING (app_person() IS NOT NULL) WITH CHECK (app_person() IS NOT NULL);
CREATE POLICY anlegen ON event_people FOR INSERT TO app_user WITH CHECK (app_person() IS NOT NULL);
CREATE POLICY loeschen ON event_people FOR DELETE TO app_user USING (app_person() IS NOT NULL);
CREATE POLICY anlegen ON date_options FOR INSERT TO app_user WITH CHECK (app_person() IS NOT NULL);
CREATE POLICY loeschen ON date_options FOR DELETE TO app_user USING (app_person() IS NOT NULL);
CREATE POLICY anlegen ON tasks FOR INSERT TO app_user WITH CHECK (app_person() IS NOT NULL);
CREATE POLICY aendern ON tasks FOR UPDATE TO app_user USING (app_person() IS NOT NULL) WITH CHECK (app_person() IS NOT NULL);

CREATE POLICY antworten ON responses FOR ALL TO app_user USING (app_answers_for(person_id)) WITH CHECK (app_answers_for(person_id));
CREATE POLICY antworten ON votes FOR ALL TO app_user USING (app_answers_for(person_id)) WITH CHECK (app_answers_for(person_id));
CREATE POLICY antworten ON task_claims FOR ALL TO app_user USING (app_answers_for(person_id)) WITH CHECK (app_answers_for(person_id));
CREATE POLICY anlegen ON guests FOR INSERT TO app_user WITH CHECK (app_admin() OR family_id = app_family());
CREATE POLICY aendern ON guests FOR UPDATE TO app_user USING (app_admin() OR family_id = app_family()) WITH CHECK (app_admin() OR family_id = app_family());
CREATE POLICY anlegen ON activity FOR INSERT TO app_user WITH CHECK (person_id = app_person());
