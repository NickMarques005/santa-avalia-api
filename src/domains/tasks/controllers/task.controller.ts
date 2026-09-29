import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { TaskService } from "../services/task.service";
import { CreateTaskDto, UpdateTaskDto, UpdateTaskStatusDto, UpdateTaskChecklistItemDto } from "../dtos/task.dto";

export const taskController = {
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  createTask: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const dto = CreateTaskDto.parse(req.body);
    const created = await TaskService.createTaskService({ ...dto, createdBy: uid });
    return handleSuccess({ res, status: 201, message: "Tarefa criada com sucesso", data: created, type: "task" });
  }),

  getTaskById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const task = await TaskService.getTaskByIdService(id, uid);
    return handleSuccess({ res, message: "Tarefa encontrada", data: task, type: "task" });
  }),

  updateTask: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const dto = UpdateTaskDto.parse(req.body);
    const updated = await TaskService.updateTaskService(id, dto, uid);
    return handleSuccess({ res, message: "Tarefa atualizada", data: updated, type: "task" });
  }),

  updateTaskStatus: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const { status } = UpdateTaskStatusDto.parse(req.body);
    const updated = await TaskService.updateTaskStatusService(id, status, uid);
    return handleSuccess({ res, message: "Status da tarefa atualizado", data: updated, type: "task" });
  }),

  updateTaskChecklistItem: asyncHandler(async (req: Request, res: Response) => {
    const { id, itemId } = req.params;
    const uid = req.user!.uid;
    const { done } = UpdateTaskChecklistItemDto.parse(req.body);
    const updated = await TaskService.updateTaskChecklistItemService(id, itemId, done, uid);
    return handleSuccess({ res, message: "Item do checklist atualizado", data: updated, type: "task" });
  }),

  deleteTask: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await TaskService.deleteTaskService(id, uid);
    return handleSuccess({ res, message: "Tarefa removida" });
  }),
};
