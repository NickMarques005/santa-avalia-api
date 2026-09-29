import axios from "axios";
import { HttpError } from "@utils/errors";
import {
  GoogleFormRaw,
  GoogleFormsBatchUpdateRequest,
} from "@domains/integrations/types/googleFormsIntegration.local.types";

const GOOGLE_FORMS_API_BASE_URL = "https://forms.googleapis.com/v1/forms";

function handleGoogleFormsApiError(err: unknown, context: Record<string, unknown>): never {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;

    console.error("[GoogleFormsClient] Falha ao comunicar com a API do Google", {
      ...context,
      status,
      data: err.response?.data,
      message: err.message,
    });

    if (status === 401) {
      // Ver comentário equivalente em fetchGoogleForm — token do Google
      // vencido nunca deve reaproveitar o code de sessão expirada do app.
      throw new HttpError("Token de acesso do Google inválido ou expirado", 401, "GOOGLE_TOKEN_INVALID");
    }
    if (status === 403) {
      throw new HttpError("Sem permissão para criar formulários no Google (escopo insuficiente)", 403);
    }
    throw new HttpError("Erro ao comunicar com a API do Google Forms", 502);
  }
  throw err as Error;
}

/**
 * Chamada de leitura à Google Forms API — usada só na importação (Fase 1 do
 * RDN). O access token é de curta duração (escopo `drive.file`, obtido pelo
 * frontend via GIS), nunca persistido em banco, usado uma única vez aqui e
 * descartado.
 */
export async function fetchGoogleForm(formId: string, accessToken: string): Promise<GoogleFormRaw> {
  try {
    const { data } = await axios.get<GoogleFormRaw>(`${GOOGLE_FORMS_API_BASE_URL}/${formId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return data;
  } catch (err) {
    if (axios.isAxiosError(err)) {
      const status = err.response?.status;

      console.error("[GoogleFormsClient] Falha ao buscar form na API do Google", {
        formId,
        status,
        data: err.response?.data,
        message: err.message,
      });

      if (status === 401) {
        // Nunca reaproveitar o "code" que o errorCodeInterceptor do frontend
        // trata como sessão expirada do app (ele desloga o usuário inteiro) —
        // um token do Google vencido é um problema isolado desta integração,
        // sem relação com a sessão do Santa Avalia.
        throw new HttpError("Token de acesso do Google inválido ou expirado", 401, "GOOGLE_TOKEN_INVALID");
      }
      if (status === 403 || status === 404) {
        throw new HttpError("Sem acesso a esse formulário ou formulário não encontrado", status);
      }
      throw new HttpError("Erro ao comunicar com a API do Google Forms", 502);
    }
    throw err;
  }
}

/**
 * Cria um Google Form vazio — a API só aceita `info.title`/`info.documentTitle`
 * na criação (`documentTitle` é "output only" em qualquer update posterior,
 * só dá pra setar aqui); descrição e itens entram depois via
 * `batchUpdateGoogleForm`. `title` é o cabeçalho visível pros respondentes,
 * `documentTitle` é o nome do arquivo no Drive/aba do navegador.
 */
export async function createGoogleForm(
  title: string,
  documentTitle: string,
  accessToken: string
): Promise<{ formId: string; responderUri: string; editUri: string }> {
  try {
    const { data } = await axios.post<{ formId: string; responderUri: string }>(
      GOOGLE_FORMS_API_BASE_URL,
      { info: { title, documentTitle } },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    return {
      formId: data.formId,
      responderUri: data.responderUri,
      editUri: `https://docs.google.com/forms/d/${data.formId}/edit`,
    };
  } catch (err) {
    handleGoogleFormsApiError(err, { title, documentTitle });
  }
}

/**
 * Aplica um lote de requests (descrição + itens) num Google Form recém
 * criado. Chamada separada de `createGoogleForm` por exigência da própria
 * API (RDN "Importacao e Exportacao Google Forms" §6-C).
 */
export async function batchUpdateGoogleForm(
  formId: string,
  requests: GoogleFormsBatchUpdateRequest[],
  accessToken: string
): Promise<void> {
  if (requests.length === 0) return;
  try {
    await axios.post(
      `${GOOGLE_FORMS_API_BASE_URL}/${formId}:batchUpdate`,
      { requests },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
  } catch (err) {
    handleGoogleFormsApiError(err, { formId });
  }
}
