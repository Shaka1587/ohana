import { eventToIcs } from "../../../../lib/ics";
import { getEvent } from "../event";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { event } = await getEvent(params);
  const ics = eventToIcs(event, new URL(`/termin/${event.id}`, request.url).toString());
  if (ics === null) return new Response("Noch kein Termin", { status: 404 });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="termin.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
