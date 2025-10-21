import { Router } from "express";
import { storageImagesController } from "../controllers/storage.images.controller";

const router = Router();

// DELETE (/api/storage/images/temp)
router.delete("/temp", storageImagesController.deleteTempImage);

export default router;