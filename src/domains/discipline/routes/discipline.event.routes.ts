import { Router } from "express";
import { disciplineController } from "../controllers/discipline.controller";

const disciplineEventRouter = Router({ mergeParams: true });

// Necessita de autenticação

// criar
disciplineEventRouter.post("/", disciplineController.createDiscipline);
// listar
disciplineEventRouter.get("/", disciplineController.getAllDisciplines);
// obter por id
disciplineEventRouter.get("/:id", disciplineController.getDisciplineById);
// atualizar
disciplineEventRouter.patch("/:id", disciplineController.updateDiscipline);
// deletar
disciplineEventRouter.delete("/:id", disciplineController.deleteDiscipline);

export default disciplineEventRouter;
