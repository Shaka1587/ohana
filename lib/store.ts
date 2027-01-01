/** Liest das ganze Bild der Gruppe in einem Zug. Sechs Familien sind wenig Daten; dafür rechnet alles auf demselben Stand. */
import { asUser, type Db, type Row, type Stmt } from "./db";
import type * as M from "./model";
import { firstNames } from "./view";

const QUERIES = {
  me: `select app_person()::text as id`,
  families: `select id::text, name as surname, sort from families order by sort, created_at, id`,
  persons: `select id::text, family_id::text as "familyId", name, kind, has_login as "hasLogin", is_admin as "isAdmin", active, removed
    from persons order by family_id, case kind when 'kind' then 1 else 0 end, name, id`,
  events: `select id::text, title, starts_on::text as day, to_char(starts_at, 'HH24:MI') as time, place, address, meeting, link, note,
    audience, separate, created_by::text as "createdBy", deleted_at::text as "deletedAt" from events`,
  eventPeople: `select event_id::text as "eventId", person_id::text as "personId" from event_people`,
  responses: `select event_id::text as "eventId", person_id::text as "personId", status from responses`,
  guests: `select id::text, event_id::text as "eventId", family_id::text as "familyId", name, deleted_at::text as "deletedAt" from guests order by name, id`,
  options: `select id::text, event_id::text as "eventId", day::text, to_char(at, 'HH24:MI') as time from date_options order by day, at nulls first`,
  votes: `select option_id::text as "optionId", person_id::text as "personId", vote from votes`,
  tasks: `select id::text, event_id::text as "eventId", title, qty, deleted_at::text as "deletedAt" from tasks order by created_at, id`,
  claims: `select task_id::text as "taskId", person_id::text as "personId", qty from task_claims`,
  expenses: `select id::text, event_id::text as "eventId", title, mode, payer_family::text as "payerFamily", amount_cents::int as amount,
    unit_cents::int as unit, qty, participants::text[] as participants, created_by::text as "createdBy", deleted_at::text as "deletedAt"
    from expenses order by created_at, id`,
  shares: `select s.id::text, s.expense_id::text as "expenseId", s.family_id::text as "familyId", s.qty, s.cents::int as cents,
    s.paid_at is not null as paid, s.settlement_id::text as "settlementId"
    from shares s join families f on f.id = s.family_id order by f.sort, f.created_at, f.id, s.id`,
  items: `select id::text, expense_id::text as "expenseId", title, qty, cents::int as cents, units from receipt_items order by expense_id, sort`,
  itemClaims: `select item_id::text as "itemId", family_id::text as "familyId", qty from receipt_claims`,
  settlements: `select id::text, event_id::text as "eventId", created_by::text as "createdBy",
    to_char(created_at at time zone 'Europe/Berlin', 'YYYY-MM-DD') as day, cancelled_at is not null as cancelled from settlements order by created_at desc`,
  transfers: `select id::text, settlement_id::text as "settlementId", from_family::text as "from", to_family::text as "to",
    cents::int as cents, received_at is not null as received from transfers order by cents desc, id`,
} as const;

const KEYS = Object.keys(QUERIES) as (keyof typeof QUERIES)[];

/** null = eingeloggt, aber nicht (mehr) freigeschaltet. */
export async function loadGroup(db: Db, userId: string): Promise<M.Group | null> {
  const results = await asUser(db, userId, KEYS.map((k) => ({ text: QUERIES[k] })), { readOnly: true });
  const data = Object.fromEntries(KEYS.map((k, i) => [k, results[i]])) as Record<keyof typeof QUERIES, Row[]>;
  const { me: meRows, ...rest } = data;
  const group = rest as unknown as Omit<M.Group, "me">;
  const me = group.persons.find((p) => p.id === meRows[0]?.id);
  group.families = group.families.map((f) => ({ ...f, name: f.surname || firstNames(group.persons, f.id) }));
  return me ? { ...group, me } : null;
}

export async function loadActivity(db: Db, userId: string, eventId: string | null, limit: number): Promise<M.Activity[]> {
  const [rows] = await asUser(
    db,
    userId,
    [
      {
        text: `select id::int, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, person_id::text as "personId",
          event_id::text as "eventId", text from activity where $1::uuid is null or event_id = $1::uuid order by id desc limit $2`,
        params: [eventId, limit],
      },
    ],
    { readOnly: true },
  );
  return rows as unknown as M.Activity[];
}

export const note = (eventId: string | null, text: string): Stmt => ({
  text: "insert into activity (event_id, text) values ($1, $2)",
  params: [eventId, text.slice(0, 300)],
});
