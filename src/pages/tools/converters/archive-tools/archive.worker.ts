import { exportArchive, openArchive, OpenArchive } from './service';
import { MAX_INPUT_BYTES } from './shared';
import { WorkerRequest, WorkerResponse } from './types';

let archive: OpenArchive | null = null;
let busy = false;
const send = (message: WorkerResponse) => self.postMessage(message);
const progress = (message: string) => send({ type: 'progress', message });

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (busy) return;
  busy = true;
  try {
    if (data.type === 'open') {
      archive = null;
      if (data.file.size > MAX_INPUT_BYTES)
        throw new Error('Choose an archive no larger than 50 MiB.');
      archive = await openArchive(
        new Uint8Array(await data.file.arrayBuffer()),
        data.file.name,
        data.mode,
        progress
      );
      send({ type: 'opened', summary: archive.summary });
    } else {
      if (!archive) throw new Error('Choose an archive first.');
      if (data.type === 'export') {
        send({
          type: 'result',
          ...(await exportArchive(archive, data.format, progress))
        });
      } else {
        const entry = archive.entries.find(
          (entry) => entry.path === data.path && !entry.directory
        );
        if (!entry) throw new Error('This file was not found in the archive.');
        send({
          type: 'file',
          blob: new Blob([new Uint8Array(entry.data)], {
            type: 'application/octet-stream'
          }),
          filename: entry.path.split('/').pop()!
        });
      }
    }
  } catch (error) {
    send({
      type: 'error',
      message:
        error instanceof Error
          ? error.message
          : 'Could not process this archive.'
    });
  } finally {
    busy = false;
  }
};
