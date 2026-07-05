import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { accountReactivationService } from "../services/accountReactivation.service";
import {
    RequestReactivationTokenSchema,
    ConfirmReactivationTokenSchema,
} from "../dtos/request/accountReactivation.dto";

export const accountReactivationController = {
    requestReactivationToken: asyncHandler(async (req: Request, res: Response) => {
        const { identifier } = RequestReactivationTokenSchema.parse(req.body);
        await accountReactivationService.requestReactivationToken(identifier);

        return handleSuccess({
            res,
            message: "Se uma conta inativa for encontrada com essas informações, você receberá um e-mail com o link de reativação.",
        });
    }),

    confirmReactivationToken: asyncHandler(async (req: Request, res: Response) => {
        const { token, message } = ConfirmReactivationTokenSchema.parse(req.body);
        await accountReactivationService.confirmReactivationToken(token, message);

        return handleSuccess({
            res,
            message: "Solicitação de reativação enviada com sucesso. Você receberá um e-mail quando for analisada pelo administrador.",
        });
    }),
};
