import { fetchFile } from '@ffmpeg/util';
import { runFFmpegTask } from 'lib/ffmpeg';

export const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

export async function convertVideoToMp4(input: File): Promise<File> {
  const match = /\.(mov|mkv|webm)$/i.exec(input.name);
  if (!match) throw new Error('Choose a MOV, MKV, or WebM video file.');
  if (!input.size || input.size > MAX_VIDEO_BYTES)
    throw new Error('Choose a video between 1 byte and 150 MiB.');
  const extension = match[1].toLowerCase();
  return runFFmpegTask(async ({ ffmpeg, tempFile }) => {
    const source = tempFile(`.${extension}`);
    const target = tempFile('.mp4');
    await ffmpeg.writeFile(source, await fetchFile(input));
    await ffmpeg.exec([
      '-i',
      source,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      target
    ]);
    const data = await ffmpeg.readFile(target);
    const blob = new Blob([new Uint8Array(data as Uint8Array)], {
      type: 'video/mp4'
    });
    if (!blob.size)
      throw new Error(
        'No MP4 video was produced. This file may use a codec that is not included in the browser converter.'
      );
    return new File([blob], `${input.name.replace(/\.[^.]+$/, '')}.mp4`, {
      type: 'video/mp4'
    });
  });
}
