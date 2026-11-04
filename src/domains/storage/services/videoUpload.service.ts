import { videoMimeFromKey, videoStorageService } from "@resources/storage/services/videoStorage.service";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { Mp4ProbeError, probeMp4 } from "../helpers/mp4Probe.helper";
import {
  VIDEO_DURATION_TOLERANCE_SEC,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_DURATION_SEC,
  VIDEO_MIME_EXTENSION,
  VIDEO_PLAYBACK_URL_TTL_SEC,
  VIDEO_TEMP_KEY_PATTERN,
} from "../constants/video.constants";

const HEVC_CODECS = new Set(["hvc1", "hev1"]);
/** Áudio que os navegadores tocam em MP4/MOV (AAC/MP3 vêm como `mp4a`). Outros (AC-3, E-AC-3, ALAC, PCM…) costumam ficar mudos. */
const BROWSER_SAFE_AUDIO_CODECS = new Set(["mp4a", "Opus", "fLaC"]);

export interface VideoUploadInit {
  videoId: string;
  uploadUrl: string;
  expiresIn: number;
  headers: Record<string, string>;
}

export interface VideoUploadResult {
  videoId: string;
  mimeType: string;
  size: number;
  durationSec: number;
  /** HEVC (comum em .mov de iPhone) pode não tocar no Chrome/Firefox: a UI avisa e sugere exportar em H.264. */
  codecWarning: boolean;
  /** O áudio está num formato que muitos navegadores não tocam: o vídeo pode ficar mudo. Sem trilha de áudio não avisa. */
  audioWarning: boolean;
}

const formatMb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

export const videoUploadService = {
  /** URL de reprodução de um vídeo ainda em temp/ (o que o builder acabou de enviar). */
  async previewUrl(videoId: string): Promise<{ url: string; mimeType: string; expiresIn: number }> {
    const mimeType = VIDEO_TEMP_KEY_PATTERN.test(videoId) ? videoMimeFromKey(videoId) : null;
    if (!mimeType) throw new BadRequestError("Vídeo inválido.");
    const url = await videoStorageService.getPlaybackUrl(videoId, mimeType);
    return { url, mimeType, expiresIn: VIDEO_PLAYBACK_URL_TTL_SEC };
  },

  /** Valida tipo/tamanho DECLARADOS e emite a URL de envio. Nada é gravado aqui: a key só vale se `complete` a aprovar. */
  async init(input: { mimeType: string; size: number }): Promise<VideoUploadInit> {
    if (!(input.mimeType in VIDEO_MIME_EXTENSION)) throw new BadRequestError("Envie um vídeo MP4 ou MOV.");
    if (!Number.isInteger(input.size) || input.size <= 0) throw new BadRequestError("Tamanho do vídeo inválido.");
    if (input.size > VIDEO_MAX_BYTES) throw new BadRequestError(`O vídeo deve ter no máximo ${formatMb(VIDEO_MAX_BYTES)} MB.`);

    const { key, url, expiresIn, headers } = await videoStorageService.createUploadUrl(input.mimeType, input.size);
    return { videoId: key, uploadUrl: url, expiresIn, headers };
  },

  /**
   * Confere o objeto que o navegador enviou: tamanho real (HEAD), contêiner MP4/MOV e duração (`mvhd`, por leituras
   * de faixa). Qualquer reprovação apaga o temporário — o cliente nunca consegue "aprovar" um arquivo por conta própria.
   */
  async complete(videoId: string): Promise<VideoUploadResult> {
    if (!VIDEO_TEMP_KEY_PATTERN.test(videoId)) throw new BadRequestError("Vídeo inválido.");
    const mimeType = videoMimeFromKey(videoId);
    if (!mimeType) throw new BadRequestError("Vídeo inválido.");

    const head = await videoStorageService.head(videoId);
    if (!head) throw new NotFoundError("Envio do vídeo não encontrado. Envie o arquivo novamente.");

    const reject = async (message: string): Promise<never> => {
      await videoStorageService.delete(videoId).catch((err) => console.error("(video) Falha ao apagar temporário reprovado:", err));
      throw new BadRequestError(message);
    };

    if (head.size <= 0 || head.size > VIDEO_MAX_BYTES) {
      return reject(`O vídeo deve ter no máximo ${formatMb(VIDEO_MAX_BYTES)} MB.`);
    }

    let probe;
    try {
      probe = await probeMp4((start, length) => videoStorageService.readRange(videoId, start, Math.min(length, head.size - start)), head.size);
    } catch (err) {
      if (err instanceof Mp4ProbeError) return reject(err.message);
      throw err;
    }

    if (probe.durationSec > VIDEO_MAX_DURATION_SEC + VIDEO_DURATION_TOLERANCE_SEC) {
      return reject(`O vídeo deve ter no máximo ${Math.floor(VIDEO_MAX_DURATION_SEC / 60)} minutos.`);
    }

    return {
      videoId,
      mimeType,
      size: head.size,
      durationSec: Math.round(probe.durationSec * 10) / 10,
      codecWarning: !!probe.videoCodec && HEVC_CODECS.has(probe.videoCodec),
      audioWarning: !!probe.audioCodec && !BROWSER_SAFE_AUDIO_CODECS.has(probe.audioCodec),
    };
  },
};
