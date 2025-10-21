import { HandleErrorOptions, HandleSuccessOptions } from "@app-types/response/response.types";

export const handleError = ({
  res,
  status = 500,
  error = "Erro desconhecido",
  data,
  code,
  meta,
}: HandleErrorOptions) => {
  return res.status(status).json({
    success: false,
    error: `(${status}) ${status === 500 ? "Erro interno no servidor" : "Houve um erro"} - ${error}`,
    ...(code ? { code } : {}),
    ...(data ? { data } : {}),
    ...(meta ? { meta } : {}),
  });
};

export const handleSuccess = ({
  res,
  status = 200,
  message = null,
  data,
  type,
  meta,
}: HandleSuccessOptions) => {
  return res.status(status).json({
    success: true,
    ...(message ? { message } : {}),
    ...(data ? { data } : {}),
    ...(type ? { type } : {}),
    ...(meta ? { meta } : {}),
  });
};
