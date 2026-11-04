import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { AcceptLegalSchema } from "../dtos/request/legal.dto";
import { legalService } from "../services/legal.service";

export const legalController = {
  accept: asyncHandler(async (req, res) => {
    const input = AcceptLegalSchema.parse(req.body);
    const legal = await legalService.accept(req.user!.uid, input);

    return handleSuccess({
      res,
      message: "Aceite registrado.",
      data: legal,
    });
  }),
};
