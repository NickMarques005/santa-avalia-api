import { Router } from "express";
import templateDisciplineRouter from "./discipline/routes/template-discipline.route";

const templatesRouter = Router();

templatesRouter.use("/disciplines", templateDisciplineRouter);

export default templatesRouter;