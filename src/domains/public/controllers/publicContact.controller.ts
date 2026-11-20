import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { mailTemplates } from "@resources/mail/mailTemplates/mailTemplates";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { PublicContactDto } from "../dtos/publicContact.dto";

export const publicContactController = {
  // POST /public/contact — vira e-mail para o suporte (SUPPORT_CONTACT_EMAIL, senão o remetente do app).
  send: asyncHandler(async (req: Request, res: Response) => {
    const input = PublicContactDto.parse(req.body);
    const to = process.env.SUPPORT_CONTACT_EMAIL || process.env.MAIL_FROM_SENDER_EMAIL!;
    await addTransactionalEmailJob({
      type: "prebuilt",
      payload: { email: to, replyTo: input.email, ...mailTemplates.supportContact(input) },
    });
    return handleSuccess({ res, status: 202, data: null, type: "public-contact" });
  }),
};
