import { EventQueryOpts } from "../types/event.query.types";

export function applyQueryOptsToFilter(queryObj: any, opts?: EventQueryOpts) {
  if (!opts) return queryObj;
  if (opts.statuses && Array.isArray(opts.statuses) && opts.statuses.length > 0) {
    queryObj.status = { $in: opts.statuses };
  }
  if (opts.onlyPublished) {
    queryObj.isPublished = true;
  }
  // qualquer filtro extra pode ser aplicado aqui (por convenção)
  return queryObj;
}