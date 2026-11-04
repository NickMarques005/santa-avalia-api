import type { LiveEventCompactResponse } from "../dtos/eventListing.dto";
import { resolveEventEndIso } from "@domains/evaluations/utils/evaluationListItem.helper";

/** Documento lean de `findLiveEventsByUserId` → item do widget global de eventos em andamento. */
export const mapToLiveEventCompactItem = (doc: any, activeCount?: number): LiveEventCompactResponse => ({
  id: String(doc._id),
  slug: doc.slug,
  name: doc.name,
  status: "in_progress",
  description: doc.description || null,
  imageUrl: doc.image?.url ?? null,
  endsAt: resolveEventEndIso(doc),
  memberCount: (doc.memberIds ?? []).length,
  ...(activeCount !== undefined ? { activeCount } : {}),
});
