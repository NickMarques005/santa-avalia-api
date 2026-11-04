import { VIDEO_FOLDER_MAP } from "@app-types/storage/storagePaths.types";

/**
 * Os blocos de vídeo guardam `video.videoId` = key do objeto no R2 (nunca URL: a reprodução usa URL assinada pedida
 * na hora). Rotas de reprodução recebem só o NOME do arquivo (`<uuid>.<ext>`) — a key é reconstruída aqui e precisa
 * constar num bloco de vídeo do formulário, então ninguém toca um objeto do bucket que o form não referencia.
 */
const VIDEO_FILE_PATTERN = /^[0-9a-f-]{36}\.(mp4|mov)$/;

export interface FormVideoRef {
    videoId: string;
    mimeType: string;
}

type SectionsWithVideos = { content?: { type?: string; video?: { videoId?: string | null; mimeType?: string | null } | null }[] }[];

export const isValidVideoFileName = (videoFile: string): boolean => VIDEO_FILE_PATTERN.test(videoFile);

export const videoKeyFromFileName = (videoFile: string): string => `${VIDEO_FOLDER_MAP["form-video"]}/${videoFile}`;

/** O vídeo (definitivo) que o formulário referencia com esse nome de arquivo, ou `null`. */
export const findFormVideo = (sections: SectionsWithVideos | undefined | null, videoFile: string): FormVideoRef | null => {
    if (!isValidVideoFileName(videoFile)) return null;
    const key = videoKeyFromFileName(videoFile);
    for (const section of sections ?? []) {
        for (const content of section.content ?? []) {
            if (content.type === "video" && content.video?.videoId === key && content.video.mimeType) {
                return { videoId: key, mimeType: content.video.mimeType };
            }
        }
    }
    return null;
};
