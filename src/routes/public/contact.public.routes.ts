import { Router } from "express";
import { rateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { publicContactController } from "@domains/public/controllers/publicContact.controller";

/** Ajuda → Contato (`/api/public/contact`) — sem login; 5 envios/IP/hora. */
const contactPublicRouter = Router();

contactPublicRouter.post("/", rateLimitMiddleware("supportContact", "ip"), publicContactController.send);

export default contactPublicRouter;
