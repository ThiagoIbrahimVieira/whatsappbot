import fs from 'node:fs/promises';
import path from 'node:path';
import { CONSTANTS } from '../config/constants.js';
import { probeMediaWithFFmpeg, runFFmpeg } from './ffmpeg.js';
import { ProcessingError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
/**
 * Monta filtro `atempo` encadeado válido para FFmpeg (range suportado por estágio: 0.5..2.0).
 */
function buildAtempoFilter(speed) {
    if (!Number.isFinite(speed) || Math.abs(speed - 1.0) < 0.01)
        return [];
    const filters = [];
    let remaining = Math.max(0.25, Math.min(4.0, speed));
    while (remaining > 2.0) {
        filters.push('atempo=2.0');
        remaining /= 2.0;
    }
    while (remaining < 0.5) {
        filters.push('atempo=0.5');
        remaining /= 0.5;
    }
    filters.push(`atempo=${remaining.toFixed(3)}`);
    return filters;
}
/**
 * Extrai e converte áudio para Ogg/Opus mono 48 kHz compatível com o player nativo do WhatsApp
 * (Android e iOS) e verifica silêncio com `volumedetect`.
 */
export async function extractAudioToOpus(inputPath, outputDir, options = {}) {
    try {
        const probe = await probeMediaWithFFmpeg(inputPath);
        if (!probe.hasAudio) {
            return {
                audioBuffer: null,
                durationSeconds: 0,
                durationMs: 0,
                isSilent: false,
                reason: 'no_audio',
            };
        }
        const rawDuration = probe.durationSeconds > 0 ? probe.durationSeconds : CONSTANTS.SOUND_STICKER_MAX_AUDIO_SECONDS;
        const speed = options.speed && options.speed >= 0.25 && options.speed <= 4.0 ? options.speed : 1.0;
        const hardMax = options.allowLongDuration
            ? Math.max(10, options.maxDurationSeconds || 120)
            : Math.min(options.maxDurationSeconds || CONSTANTS.SOUND_STICKER_MAX_AUDIO_SECONDS, CONSTANTS.SOUND_STICKER_MAX_AUDIO_SECONDS);
        // Duração na linha de tempo da entrada para que após o atempo caiba em hardMax
        const sourceReadSeconds = Math.min(rawDuration, hardMax * speed);
        const effectiveDuration = Math.max(0.3, Math.min(hardMax, sourceReadSeconds / speed));
        const maxBytes = options.allowLongDuration
            ? 5 * 1024 * 1024
            : CONSTANTS.SOUND_STICKER_MAX_AUDIO_BYTES;
        const fadeOutStart = Math.max(0.05, effectiveDuration - 0.12).toFixed(3);
        const audioFilters = [
            ...buildAtempoFilter(speed),
            'afade=t=in:d=0.02',
            `afade=t=out:st=${fadeOutStart}:d=0.12`,
            'volumedetect',
        ].join(',');
        const bitrates = ['64k', '40k', '28k'];
        let finalBuffer = null;
        let finalPath;
        let isSilent = false;
        for (const bitrate of bitrates) {
            const outPath = path.join(outputDir, `sticker_audio_${bitrate}.ogg`);
            const args = [
                '-y',
                '-threads',
                '2',
                '-t',
                sourceReadSeconds.toFixed(3),
                '-i',
                inputPath,
                '-map',
                '0:a:0',
                '-vn',
                '-sn',
                '-dn',
                '-ac',
                '1',
                '-ar',
                '48000',
                '-af',
                audioFilters,
                '-c:a',
                'libopus',
                '-b:a',
                bitrate,
                '-application',
                'audio',
                '-avoid_negative_ts',
                'make_zero',
                '-map_metadata',
                '-1',
                '-f',
                'ogg',
                outPath,
            ];
            const { stderr } = await runFFmpeg(args);
            const maxVolMatch = /max_volume:\s*(-?[\d.]+|-inf)\s*dB/i.exec(stderr || '');
            if (maxVolMatch) {
                const vol = maxVolMatch[1] === '-inf' ? -Infinity : Number(maxVolMatch[1]);
                isSilent = Number.isFinite(vol) ? vol <= CONSTANTS.SOUND_STICKER_SILENCE_DB : vol === -Infinity;
            }
            if (isSilent) {
                return {
                    audioBuffer: null,
                    durationSeconds: Math.round(effectiveDuration),
                    durationMs: Math.round(effectiveDuration * 1000),
                    isSilent: true,
                    reason: 'silent',
                };
            }
            const buf = await fs.readFile(outPath);
            if (buf.length > 0 && buf.length <= maxBytes) {
                finalBuffer = buf;
                finalPath = outPath;
                break;
            }
            finalBuffer = buf;
            finalPath = outPath;
        }
        if (!finalBuffer || finalBuffer.length === 0) {
            return {
                audioBuffer: null,
                durationSeconds: 0,
                durationMs: 0,
                isSilent: false,
                reason: 'failed',
            };
        }
        if (finalBuffer.length > maxBytes) {
            return {
                audioBuffer: null,
                durationSeconds: Math.round(effectiveDuration),
                durationMs: Math.round(effectiveDuration * 1000),
                isSilent: false,
                reason: 'too_large',
            };
        }
        const outProbe = finalPath ? await probeMediaWithFFmpeg(finalPath).catch(() => null) : null;
        const realDurationSec = outProbe && outProbe.durationSeconds > 0 ? outProbe.durationSeconds : effectiveDuration;
        return {
            audioBuffer: finalBuffer,
            audioPath: finalPath,
            durationSeconds: Math.max(1, Math.round(realDurationSec)),
            durationMs: Math.max(300, Math.round(realDurationSec * 1000)),
            isSilent: false,
        };
    }
    catch (err) {
        logger.warn({ err: err?.message, inputPath }, 'Falha não-fatal ao extrair áudio para Opus');
        return {
            audioBuffer: null,
            durationSeconds: 0,
            durationMs: 0,
            isSilent: false,
            reason: 'failed',
        };
    }
}
/**
 * Converte vídeo ou arquivo de áudio completo (até 120s) para Ogg/Opus pronto para envio via WhatsApp.
 */
export async function extractPlayableAudio(inputPath, outputDir) {
    const result = await extractAudioToOpus(inputPath, outputDir, {
        maxDurationSeconds: 120,
        allowLongDuration: true,
    });
    if (!result.audioBuffer) {
        if (result.reason === 'no_audio') {
            throw new ProcessingError('A mídia não possui faixa de áudio.', '🔇 Essa mídia não possui faixa de áudio.');
        }
        if (result.reason === 'silent') {
            throw new ProcessingError('O áudio está completamente silencioso.', '🔇 O áudio dessa mídia está mudo/silencioso.');
        }
        throw new ProcessingError('Não foi possível extrair o áudio dessa mídia.', '❌ Não consegui extrair o áudio dessa mídia.');
    }
    return {
        audioBuffer: result.audioBuffer,
        durationSeconds: result.durationSeconds,
    };
}
//# sourceMappingURL=audio-processor.js.map