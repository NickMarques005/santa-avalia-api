import { Router } from "express";
import storageImagesRoutes from "./images/routes/storage.images.routes";

const router = Router();

// Encaminha tudo que for /storage/images para as rotas específicas de imagens
router.use("/images", storageImagesRoutes);

export default router;