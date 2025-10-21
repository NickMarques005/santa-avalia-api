import { EventQueryOpts } from "../types/event.query.types";

export function applyQueryOptsToFilter(queryObj: any, opts?: EventQueryOpts) {
  if (!opts) return queryObj;
  if (opts.status && Array.isArray(opts.status) && opts.status.length > 0) {
    queryObj.status = { $in: opts.status };
  }
  if (opts.onlyPublished) {
    queryObj.isPublished = true;
  }
  // qualquer filtro extra pode ser aplicado aqui (por convenção)
  return queryObj;
}