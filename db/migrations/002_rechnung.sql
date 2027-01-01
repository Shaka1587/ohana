-- Migration 002: Restaurantrechnung mit Posten zum Ankreuzen (docs/auftraege/002.md).
-- Ausführen als Owner-Rolle durch Claude, nach 001. Grundsätze wie dort: RLS auf jeder Tabelle, Geld nur über Funktionen.
--
-- Was eine Familie schuldet, hängt nur von ihren eigenen Kreuzen ab, nie von denen der anderen:
--   Betrag × (Summe ihrer Posten) / (Summe aller Posten), auf ganze Cent abgerundet.
-- Trinkgeld und Rabatt verteilen sich dadurch anteilig. Bereits Bezahltes ändert sich nicht, wenn andere weiter ankreuzen.

ALTER TABLE expenses DROP CONSTRAINT expenses_mode_check,
  ADD CONSTRAINT expenses_mode_check CHECK (mode IN ('familie', 'person', 'menge', 'rechnung'));

CREATE TABLE receipt_items (
  id uuid PRIMARY KEY,
  expense_id uuid NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  sort integer NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 999),
  -- Preis der ganzen Zeile, nicht pro Stück: So gehen auch krumme Stückpreise auf.
  cents bigint NOT NULL CHECK (cents BETWEEN 1 AND 10000000),
  -- In wie viele gleiche Teile die ganze Zeile zerfällt. Ungeteilt sind das die Stück (units = qty);
  -- teilen sich 6 Leute 3 Flaschen, sind es 6. Kreuze zählen in diesen Teilen.
  units integer NOT NULL CHECK (units BETWEEN 1 AND 999)
);
CREATE INDEX receipt_items_expense ON receipt_items (expense_id);

CREATE TABLE receipt_claims (
  item_id uuid NOT NULL REFERENCES receipt_items (id) ON DELETE CASCADE,
  family_id uuid NOT NULL REFERENCES families (id),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 999),
  PRIMARY KEY (item_id, family_id)
);

-- Offenen Anteil einer Familie neu bestimmen. Nur innerhalb von lock_money aufrufen.
-- Neue Zeile statt Änderung: Wer noch den alten Betrag sieht, kann ihn nicht mehr abhaken oder abrechnen.
CREATE FUNCTION refresh_receipt_share(p_expense uuid, p_family uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_exp expenses; v_total bigint; v_item record; v_num numeric := 0; v_den numeric := 1; v_gcd numeric; v_due bigint; v_fixed bigint; v_open bigint;
BEGIN
  SELECT * INTO v_exp FROM expenses WHERE id = p_expense;
  SELECT sum(cents) INTO v_total FROM receipt_items WHERE expense_id = p_expense;
  -- Exakt als gekürzter Bruch v_num / v_den: Dezimalzahlen lägen bei 1/3 + 2/3 knapp daneben und könnten einen Cent kosten.
  FOR v_item IN
    SELECT i.cents * c.qty AS part, i.units AS qty FROM receipt_items i JOIN receipt_claims c ON c.item_id = i.id
    WHERE i.expense_id = p_expense AND c.family_id = p_family
  LOOP
    v_num := v_num * v_item.qty + v_item.part * v_den;
    v_den := v_den * v_item.qty;
    v_gcd := gcd(v_num, v_den);
    v_num := div(v_num, v_gcd);
    v_den := div(v_den, v_gcd);
  END LOOP;
  v_due := div(v_exp.amount_cents * v_num, v_total * v_den);
  IF p_family = v_exp.payer_family AND NOT EXISTS (
    SELECT 1 FROM receipt_items i WHERE i.expense_id = p_expense
      AND i.units > (SELECT coalesce(sum(c.qty), 0) FROM receipt_claims c WHERE c.item_id = i.id)
  ) THEN
    -- Alles angekreuzt: Die zahlende Familie trägt den Rest, also auch übrige Cent.
    SELECT v_exp.amount_cents - coalesce(sum(cents), 0) INTO v_due FROM shares WHERE expense_id = p_expense AND family_id <> p_family;
  END IF;
  SELECT coalesce(sum(cents) FILTER (WHERE paid_at IS NOT NULL OR settlement_id IS NOT NULL), 0),
         coalesce(sum(cents) FILTER (WHERE paid_at IS NULL AND settlement_id IS NULL), 0)
    INTO v_fixed, v_open FROM shares WHERE expense_id = p_expense AND family_id = p_family;
  IF v_due < v_fixed THEN PERFORM fail('SCHON_BEZAHLT'); END IF;
  IF v_due = v_fixed + v_open THEN RETURN; END IF;
  DELETE FROM shares WHERE expense_id = p_expense AND family_id = p_family AND paid_at IS NULL AND settlement_id IS NULL;
  IF v_due > v_fixed THEN
    INSERT INTO shares (expense_id, family_id, cents) VALUES (p_expense, p_family, v_due - v_fixed);
  END IF;
END $$;

-- Rechnung anlegen oder ändern. Posten mit bekannter ID behalten ihre Kreuze, fehlende Posten fallen weg.
CREATE FUNCTION save_receipt(
  p_new boolean, p_id uuid, p_event uuid, p_title text, p_payer uuid, p_amount bigint,
  p_items uuid[], p_titles text[], p_qtys integer[], p_cents bigint[], p_units integer[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_old expenses; v_family uuid;
BEGIN
  PERFORM lock_money();
  PERFORM 1 FROM events WHERE id = p_event AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN PERFORM fail('WEG'); END IF;
  IF coalesce(cardinality(p_items), 0) NOT BETWEEN 1 AND 100 OR cardinality(p_titles) <> cardinality(p_items)
    OR cardinality(p_qtys) <> cardinality(p_items) OR cardinality(p_cents) <> cardinality(p_items) OR cardinality(p_units) <> cardinality(p_items)
    OR (SELECT count(DISTINCT i) FROM unnest(p_items) i) <> cardinality(p_items)
  THEN PERFORM fail('SUMME'); END IF;

  IF p_new THEN
    INSERT INTO expenses (id, event_id, title, mode, payer_family, amount_cents, created_by)
      VALUES (p_id, p_event, p_title, 'rechnung', p_payer, p_amount, app_person());
  ELSE
    SELECT * INTO v_old FROM expenses WHERE id = p_id AND event_id = p_event AND deleted_at IS NULL FOR UPDATE;
    IF v_old.id IS NULL OR v_old.mode <> 'rechnung' THEN PERFORM fail('WEG'); END IF;
    IF NOT may_manage(v_old) THEN PERFORM fail('KEIN_RECHT'); END IF;
    IF EXISTS (SELECT 1 FROM shares WHERE expense_id = p_id AND (paid_at IS NOT NULL OR settlement_id IS NOT NULL)) THEN
      PERFORM fail('SCHON_BEZAHLT');
    END IF;
    UPDATE expenses SET title = p_title, payer_family = p_payer, amount_cents = p_amount WHERE id = p_id;
    DELETE FROM shares WHERE expense_id = p_id;
    DELETE FROM receipt_items WHERE expense_id = p_id AND id <> ALL (p_items);
  END IF;

  INSERT INTO receipt_items AS r (id, expense_id, sort, title, qty, cents, units)
    SELECT i, p_id, n, t, q, c, k FROM unnest(p_items, p_titles, p_qtys, p_cents, p_units) WITH ORDINALITY AS x (i, t, q, c, k, n)
    -- Die Teilung bekannter Posten bleibt, sonst passten die Kreuze nicht mehr.
    ON CONFLICT (id) DO UPDATE SET sort = excluded.sort, title = excluded.title, qty = excluded.qty, cents = excluded.cents,
      units = CASE WHEN r.units = r.qty THEN excluded.qty ELSE r.units END
      WHERE r.expense_id = p_id;
  -- Eine ID aus einer anderen Rechnung wurde oben still übergangen.
  IF (SELECT count(*) FROM receipt_items WHERE expense_id = p_id) <> cardinality(p_items) THEN PERFORM fail('WEG'); END IF;
  IF EXISTS (
    SELECT 1 FROM receipt_items i JOIN receipt_claims c ON c.item_id = i.id WHERE i.expense_id = p_id GROUP BY i.id HAVING sum(c.qty) > i.units
  ) THEN PERFORM fail('NICHT_GENUG'); END IF;

  FOR v_family IN
    SELECT DISTINCT c.family_id FROM receipt_claims c JOIN receipt_items i ON i.id = c.item_id WHERE i.expense_id = p_id AND c.family_id <> p_payer
  LOOP PERFORM refresh_receipt_share(p_id, v_family); END LOOP;
  PERFORM refresh_receipt_share(p_id, p_payer);
END $$;

-- „Wir hatten n davon.“ Nie mehr als auf der Rechnung steht, auch wenn alle am Tisch gleichzeitig tippen.
-- p_units ist die Teilung, die auf dem Bildschirm stand: Hat inzwischen jemand neu geteilt, hieße dieselbe Zahl etwas anderes.
CREATE FUNCTION claim_item(p_item uuid, p_family uuid, p_n integer, p_units integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_item receipt_items; v_exp expenses; v_others integer;
BEGIN
  PERFORM lock_money();
  SELECT * INTO v_item FROM receipt_items WHERE id = p_item FOR UPDATE;
  SELECT e.* INTO v_exp FROM expenses e JOIN events v ON v.id = e.event_id
    WHERE e.id = v_item.expense_id AND e.deleted_at IS NULL AND v.deleted_at IS NULL FOR UPDATE OF e;
  IF v_exp.id IS NULL THEN PERFORM fail('WEG'); END IF;
  IF p_family <> app_family() AND NOT may_manage(v_exp) THEN PERFORM fail('KEIN_RECHT'); END IF;
  IF p_n IS NULL OR p_n < 0 THEN PERFORM fail('SUMME'); END IF;
  IF p_units IS DISTINCT FROM v_item.units THEN PERFORM fail('VERALTET'); END IF;
  SELECT coalesce(sum(qty), 0) INTO v_others FROM receipt_claims WHERE item_id = p_item AND family_id <> p_family;
  IF v_others + p_n > v_item.units THEN PERFORM fail('NICHT_GENUG'); END IF;
  IF p_n = 0 THEN
    DELETE FROM receipt_claims WHERE item_id = p_item AND family_id = p_family;
  ELSE
    INSERT INTO receipt_claims (item_id, family_id, qty) VALUES (p_item, p_family, p_n)
      ON CONFLICT (item_id, family_id) DO UPDATE SET qty = excluded.qty;
  END IF;
  IF p_family <> v_exp.payer_family THEN PERFORM refresh_receipt_share(v_exp.id, p_family); END IF;
  PERFORM refresh_receipt_share(v_exp.id, v_exp.payer_family);
END $$;

-- „Das haben wir uns zu sechst geteilt“: die ganze Zeile durch p_units; p_units = Stückzahl hebt die Teilung auf. Darf jede Person: Vorhandene Kreuze werden nur umgerechnet, niemand schuldet dadurch mehr oder weniger.
CREATE FUNCTION split_item(p_item uuid, p_units integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_item receipt_items;
BEGIN
  PERFORM lock_money();
  SELECT i.* INTO v_item FROM receipt_items i JOIN expenses e ON e.id = i.expense_id JOIN events v ON v.id = e.event_id
    WHERE i.id = p_item AND e.deleted_at IS NULL AND v.deleted_at IS NULL FOR UPDATE OF i;
  IF v_item.id IS NULL THEN PERFORM fail('WEG'); END IF;
  IF p_units IS NULL OR (p_units NOT BETWEEN 1 AND 50 AND p_units <> v_item.qty) THEN PERFORM fail('SUMME'); END IF;
  IF EXISTS (SELECT 1 FROM receipt_claims WHERE item_id = p_item AND qty * p_units % v_item.units <> 0) THEN PERFORM fail('TEILUNG'); END IF;
  UPDATE receipt_claims SET qty = qty * p_units / v_item.units WHERE item_id = p_item;
  UPDATE receipt_items SET units = p_units WHERE id = p_item;
END $$;

-- Wie in 001, dazu die Sperre für Rechnungen am Anfang.
CREATE OR REPLACE FUNCTION save_expense(
  p_new boolean, p_id uuid, p_event uuid, p_title text, p_mode text, p_payer uuid, p_amount bigint,
  p_unit bigint, p_qty integer, p_participants uuid[], p_families uuid[], p_cents bigint[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_old expenses; v_taken integer;
BEGIN
  PERFORM lock_money();
  -- Rechnungen laufen nur über save_receipt; ein Wechsel ließe Posten ohne passende Anteile zurück.
  IF p_mode = 'rechnung' OR EXISTS (SELECT 1 FROM expenses WHERE id = p_id AND mode = 'rechnung') THEN PERFORM fail('SUMME'); END IF;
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

-- Jedes Event lässt sich für sich abrechnen, auch wenn es in der Kasse mitläuft (001: nur getrennte Events).
-- Ein Anteil steckt immer in höchstens einer Abrechnung, Event und Kasse können sich also nicht überschneiden.
CREATE OR REPLACE FUNCTION start_settlement(p_event uuid, p_shares uuid[], p_from uuid[], p_to uuid[], p_cents bigint[]) RETURNS uuid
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
      AND ((p_event IS NULL AND NOT v.separate) OR v.id = p_event);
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

CREATE OR REPLACE FUNCTION mark_transfer(p_transfer uuid, p_received boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_t transfers; v_s settlements;
BEGIN
  PERFORM lock_money();
  SELECT s.* INTO v_s FROM settlements s JOIN transfers t ON t.settlement_id = s.id WHERE t.id = p_transfer FOR UPDATE OF s;
  SELECT * INTO v_t FROM transfers WHERE id = p_transfer FOR UPDATE;
  IF v_t.id IS NULL OR v_s.cancelled_at IS NOT NULL THEN PERFORM fail('WEG'); END IF;
  IF v_t.to_family <> app_family() THEN PERFORM fail('KEIN_RECHT'); END IF;
  -- Event gelöscht: Eine wieder offene Zahlung wäre nirgends mehr zu sehen.
  IF NOT p_received AND v_s.event_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM events WHERE id = v_s.event_id AND deleted_at IS NULL)
  THEN PERFORM fail('WEG'); END IF;
  UPDATE transfers SET received_at = CASE WHEN p_received THEN coalesce(received_at, now()) END,
                       received_by = CASE WHEN p_received THEN coalesce(received_by, app_person()) END
    WHERE id = p_transfer;
END $$;

-- ---------------------------------------------------------------- Rechte

REVOKE ALL ON receipt_items, receipt_claims FROM PUBLIC, app_user;
REVOKE ALL ON FUNCTION refresh_receipt_share(uuid, uuid), claim_item(uuid, uuid, integer, integer), split_item(uuid, integer),
  save_receipt(boolean, uuid, uuid, text, uuid, bigint, uuid[], text[], integer[], bigint[], integer[]) FROM PUBLIC, app_user;
GRANT SELECT ON receipt_items, receipt_claims TO app_user;
GRANT EXECUTE ON FUNCTION claim_item(uuid, uuid, integer, integer), split_item(uuid, integer),
  save_receipt(boolean, uuid, uuid, text, uuid, bigint, uuid[], text[], integer[], bigint[], integer[]) TO app_user;

ALTER TABLE receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_items FORCE ROW LEVEL SECURITY;
ALTER TABLE receipt_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_claims FORCE ROW LEVEL SECURITY;
CREATE POLICY lesen ON receipt_items FOR SELECT TO app_user USING ((SELECT app_person()) IS NOT NULL);
CREATE POLICY lesen ON receipt_claims FOR SELECT TO app_user USING ((SELECT app_person()) IS NOT NULL);
