export type ArchiveMode = 'zip-tar' | 'tar-zip' | 'tar-gz' | 'extract';
export type ArchiveFormat = 'zip' | 'tar' | 'tar.gz';
export type ExportFormat = ArchiveFormat;

export interface ArchiveEntry {
  path: string;
  directory: boolean;
  data: Uint8Array;
  modified: Date;
}

export interface ArchiveSummary {
  format: ArchiveFormat;
  entries: { path: string; directory: boolean; size: number }[];
  totalBytes: number;
}

export type WorkerRequest =
  | { type: 'open'; file: File; mode: ArchiveMode }
  | { type: 'export'; format: ExportFormat }
  | { type: 'download'; path: string };

export type WorkerResponse =
  | { type: 'progress'; message: string }
  | { type: 'opened'; summary: ArchiveSummary }
  | { type: 'result'; blob: Blob; filename: string }
  | { type: 'file'; blob: Blob; filename: string }
  | { type: 'error'; message: string };
