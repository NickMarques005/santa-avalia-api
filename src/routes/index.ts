import { Router } from "express";
import { routesRegistry } from "./routesRegistry";

/**
 * Rota principal da aplicação - /api
 */
const rootRouter = Router();

routesRegistry.forEach(({ path, router: routeHandler, label }) => {
  rootRouter.use(path, routeHandler);
  if (label) {
    console.log(`[ROUTES] ${label} montada em /api${path}`);
  }
});

export default rootRouter;