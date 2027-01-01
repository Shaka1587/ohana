-- Migration 003: Jede Familie pflegt ihre eigenen Namen (docs/auftraege/003.md).
-- Ausführen als Owner-Rolle durch Claude, nach 002.
--
-- Die Policies bleiben, wie sie sind: Direkt schreibt Familien und Personen weiterhin nur die Verwaltung.
-- Alle anderen gehen über diese Funktionen. Sie ändern nur Name und Art, nie Zugang, Konto, Reihenfolge oder Verwaltung.

-- Leer heißt: Die Familie möchte keinen Nachnamen zeigen. Die App nennt dann die Vornamen der Erwachsenen.
ALTER TABLE families DROP CONSTRAINT families_name_check,
  ADD CONSTRAINT families_name_check CHECK (char_length(name) <= 40);

CREATE FUNCTION check_family(p_family uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_person() IS NULL THEN PERFORM fail('KEIN_ZUGANG'); END IF;
  IF NOT app_admin() AND p_family IS DISTINCT FROM app_family() THEN PERFORM fail('KEIN_RECHT'); END IF;
  -- Sperrt die Familie, damit zwei gleichzeitige Eingaben nicht dieselbe Nummer („Kind 1“) bekommen.
  PERFORM 1 FROM families WHERE id = p_family FOR UPDATE;
  IF NOT FOUND THEN PERFORM fail('WEG'); END IF;
END $$;

CREATE FUNCTION rename_family(p_family uuid, p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM check_family(p_family);
  UPDATE families SET name = btrim(p_name) WHERE id = p_family;
END $$;

-- Person anlegen (p_id leer) oder Name und Art ändern. Kinder dürfen ohne Namen bleiben und heißen dann „Kind 1“, „Kind 2“ …
CREATE FUNCTION save_member(p_id uuid, p_family uuid, p_name text, p_kind text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_name text := btrim(p_name);
BEGIN
  PERFORM check_family(p_family);
  IF p_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM persons WHERE id = p_id AND family_id = p_family AND NOT removed) THEN
    PERFORM fail('WEG');
  END IF;
  IF v_name = '' AND p_kind = 'kind' THEN
    SELECT 'Kind ' || min(n) INTO v_name FROM generate_series(1, 100) n
      WHERE NOT EXISTS (SELECT 1 FROM persons WHERE family_id = p_family AND NOT removed AND id IS DISTINCT FROM p_id AND name = 'Kind ' || n);
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO persons (family_id, name, kind) VALUES (p_family, v_name, p_kind);
  ELSE
    UPDATE persons SET name = v_name, kind = p_kind WHERE id = p_id;
  END IF;
END $$;

-- Aus den Listen nehmen oder zurückholen. Wer einen Zugang hat, den entfernt nur die Verwaltung: Sonst könnte man jemanden aussperren.
CREATE FUNCTION set_member_removed(p_id uuid, p_removed boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v persons;
BEGIN
  PERFORM check_family((SELECT family_id FROM persons WHERE id = p_id));
  -- Erst sperren, dann prüfen: Sonst könnte die Verwaltung die Person gerade freischalten.
  SELECT * INTO v FROM persons WHERE id = p_id FOR UPDATE;
  IF v.is_admin OR (v.user_id IS NOT NULL AND NOT app_admin()) THEN PERFORM fail('KEIN_RECHT'); END IF;
  UPDATE persons SET removed = p_removed WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION check_family(uuid), rename_family(uuid, text), save_member(uuid, uuid, text, text), set_member_removed(uuid, boolean)
  FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION rename_family(uuid, text), save_member(uuid, uuid, text, text), set_member_removed(uuid, boolean) TO app_user;
