import { Router } from "express";
import { presentationProjectController } from "../controllers/presentation-project.controller";

const presentationProjectRouter = Router({ mergeParams: true });

presentationProjectRouter.post("/", presentationProjectController.createProject);
presentationProjectRouter.post("/batch", presentationProjectController.importProjects);
presentationProjectRouter.get("/", presentationProjectController.listProjects);
presentationProjectRouter.get("/:projectId", presentationProjectController.getProject);
presentationProjectRouter.patch("/:projectId", presentationProjectController.updateProject);
presentationProjectRouter.delete("/:projectId", presentationProjectController.deleteProject);

// Vínculo form × projeto (cópia do form da biblioteca)
presentationProjectRouter.post("/:projectId/forms", presentationProjectController.linkForm);
presentationProjectRouter.delete("/:projectId/forms/:formId", presentationProjectController.unlinkForm);

// Quem avalia cada form do projeto: designação da gestão (vazio = aberto) e "pegar" um vínculo aberto
presentationProjectRouter.put("/:projectId/forms/:formId/evaluators", presentationProjectController.setFormEvaluators);
presentationProjectRouter.post("/:projectId/forms/:formId/claim", presentationProjectController.claimForm);

export default presentationProjectRouter;
