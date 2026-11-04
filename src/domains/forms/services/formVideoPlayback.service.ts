import { NotFoundError } from "@utils/errors";
import { videoStorageService } from "@resources/storage/services/videoStorage.service";
import { VIDEO_PLAYBACK_URL_TTL_SEC } from "@domains/storage/constants/video.constants";
import { findFormVideo } from "../helpers/formVideoAccess.helper";

export interface VideoPlayback {
    url: string;
    mimeType: string;
    expiresIn: number;
}

/**
 * URL assinada de reprodução de um vídeo do formulário. Quem chama já provou que pode ler o formulário; aqui o
 * arquivo precisa constar num bloco de vídeo DELE (nunca uma key arbitrária do bucket).
 */
export const getFormVideoPlayback = async (
    sections: Parameters<typeof findFormVideo>[0],
    videoFile: string,
): Promise<VideoPlayback> => {
    const video = findFormVideo(sections, videoFile);
    if (!video) throw new NotFoundError("Vídeo não encontrado neste formulário.");
    const url = await videoStorageService.getPlaybackUrl(video.videoId, video.mimeType);
    return { url, mimeType: video.mimeType, expiresIn: VIDEO_PLAYBACK_URL_TTL_SEC };
};
