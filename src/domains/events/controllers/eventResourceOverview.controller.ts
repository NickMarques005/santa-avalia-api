import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import {
  getResourceOverviewSummaryService,
  listUnifiedResourcesService,
  OverviewResourceKind,
} from "../services/eventResourceOverview.service";

const VALID_KINDS: OverviewResourceKind[] = ["project", "discipline", "form"];

const parseKind = (req: Request): OverviewResourceKind | "all" => {
  const raw = (req.query.kind as string) || "all";
  return VALID_KINDS.includes(raw as OverviewResourceKind) ? (raw as OverviewResourceKind) : "all";
};

export const eventResourceOverviewController = {
  listResources: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const kind = parseKind(req);
    const { page, limit } = parsePageLimit(req);
    // Default de 25/página (diferente do default 10 dos endpoints por
    // recurso) — é o valor pedido pra tabela/grid da Visão Geral.
    const effectiveLimit = req.query.limit ? limit : 25;
    const search = (req.query.search as string) || "";
    const rawStatus = (req.query.status as string) || null;
    // Status só faz sentido quando um único kind está selecionado — a
    // semântica difere por recurso (discipline nem tem status).
    const status = kind === "all" || !rawStatus || rawStatus === "all" ? null : rawStatus;
    const sort = (req.query.sort as string) || null;

    const result = await listUnifiedResourcesService({
      eventId,
      kind,
      search,
      status,
      sort,
      page,
      limit: effectiveLimit,
    });

    return handleSuccess({
      res,
      message: "Recursos do evento listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "resource-overview-list",
    });
  }),

  getOverviewSummary: asyncHandler(async (req: Request, res: Response) => {
    const summary = await getResourceOverviewSummaryService(req.event!.id);
    return handleSuccess({
      res,
      message: "Resumo de recursos do evento",
      data: summary,
      type: "resource-overview-summary",
    });
  }),
};
