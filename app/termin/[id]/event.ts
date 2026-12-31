import { notFound } from "next/navigation";
import { getContext, type Context } from "../../../lib/page";
import type { EventItem } from "../../../lib/model";

export async function getEvent(params: Promise<{ id: string }>): Promise<Context & { event: EventItem }> {
  const { id } = await params;
  const context = await getContext();
  const event = context.g.events.find((e) => e.id === id && !e.deletedAt);
  if (!event) notFound();
  return { ...context, event };
}
