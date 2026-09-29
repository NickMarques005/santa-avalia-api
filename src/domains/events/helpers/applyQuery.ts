import { EventQueryOpts } from "../types/event.query.types";

export function applyQueryOptsToFilter(queryObj: any, opts?: EventQueryOpts) {
  queryObj.isDeleted = { $ne: true };
  // lifecycle só é populado pelo scope "my" (ver eventListing.controller.ts) —
  // demais scopes (available/pending/all) nunca recebem esse campo e continuam
  // sempre excluindo arquivados (arquivado nunca aparece em descoberta).
  queryObj.isArchived = opts?.lifecycle === "archived" ? true : { $ne: true };
  if (!opts) return queryObj;
  if (opts.status) {
    queryObj.status = opts.status;
  }
  if (opts.onlyPublished) {
    queryObj.isPublished = true;
  }
  // qualquer filtro extra pode ser aplicado aqui (por convenção)
  return queryObj;
}