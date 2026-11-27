import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { runFFmpeg } from '../../src/media/ffmpeg.js';
import { extractAudioToOpus } from '../../src/media/audio-processor.js';
import { videoProcessor } from '../../src/media/video-processor.js';
import { createJobDir, removeJobDir } from '../../src/utils/files.js';
import { generateJobId } from '../../src/utils/ids.js';
import { CONSTANTS } from '../../src/config/constants.js';

describe('Audio Processor & Sound Sticker FFmpeg Pipeline', () => {
  let jobDir: string;
  let videoWithAudioPath: string;
  let videoMutedPath: string;
  let videoSilentTrackPath: string;

  beforeEach(async () => {
    jobDir = await createJobDir(`audio-test-${generateJobId()}`);
    videoWithAudioPath = path.join(jobDir, 'with_sound.mp4');
    videoMutedPath = path.join(jobDir, 'no_audio.mp4');
    videoSilentTrackPath = path.join(jobDir, 'silent_audio.mp4');

    await Promise.all([
      // Vídeo sintético com tom audível (440 Hz)
      runFFmpeg([
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=2:size=240x240:rate=10',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-shortest',
        videoWithAudioPath,
      ]),
      // Vídeo sem trilha de áudio
      runFFmpeg([
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=2:size=240x240:rate=10',
        '-pix_fmt', 'yuv420p',
        videoMutedPath,
      ]),
      // Vídeo com trilha de áudio porém 100% silenciosa
      runFFmpeg([
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=2:size=240x240:rate=10',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=44100',
        '-t', '2',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        videoSilentTrackPath,
      ]),
    ]);
  });

  afterEach(async () => {
    await removeJobDir(jobDir);
  });

  it('extrai áudio Ogg/Opus válido a partir de vídeo com som', async () => {
    const res = await extractAudioToOpus(videoWithAudioPath, jobDir, { maxDurationSeconds: 5 });

    expect(res.audioBuffer).not.toBeNull();
    expect(res.isSilent).toBe(false);
    expect(res.durationMs).toBeGreaterThanOrEqual(1000);
    expect(res.durationMs).toBeLessThanOrEqual(5500);
    expect(res.audioBuffer!.length).toBeLessThanOrEqual(CONSTANTS.SOUND_STICKER_MAX_AUDIO_BYTES);
    // Container OGG começa com assinatura ASCII "OggS"
    expect(res.audioBuffer!.subarray(0, 4).toString('ascii')).toBe('OggS');
  });

  it('retorna reason no_audio para vídeo sem trilha sonora', async () => {
    const res = await extractAudioToOpus(videoMutedPath, jobDir);

    expect(res.audioBuffer).toBeNull();
    expect(res.reason).toBe('no_audio');
  });

  it('detecta faixa 100% silenciosa via volumedetect e marca isSilent=true', async () => {
    const res = await extractAudioToOpus(videoSilentTrackPath, jobDir);

    expect(res.audioBuffer).toBeNull();
    expect(res.isSilent).toBe(true);
    expect(res.reason).toBe('silent');
  });

  it('videoProcessor com withSound=true gera WebP animado + Ogg/Opus juntos e faz fallback em vídeo mudo', async () => {
    const withSound = await videoProcessor.processVideo(videoWithAudioPath, jobDir, {
      fps: 10,
      withSound: true,
    });

    expect(withSound.isAnimated).toBe(true);
    expect(withSound.hasSound).toBe(true);
    expect(withSound.audioBuffer).toBeDefined();
    expect(withSound.audioBuffer!.subarray(0, 4).toString('ascii')).toBe('OggS');
    expect(withSound.sizeBytes).toBeLessThanOrEqual(CONSTANTS.ANIMATED_STICKER_MAX_BYTES);

    const mutedFallback = await videoProcessor.processVideo(videoMutedPath, jobDir, {
      fps: 10,
      withSound: true,
    });

    expect(mutedFallback.isAnimated).toBe(true);
    expect(mutedFallback.audioBuffer).toBeUndefined();
    expect(mutedFallback.soundFallbackReason).toContain('não tem faixa de áudio');
  });
});
