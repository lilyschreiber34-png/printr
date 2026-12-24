// Helpers for the parts of the app that run in the browser.

/** What the server said when it refused something, with the field it concerns when it is one field. */
export class ApiError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.field = field;
  }
}

/** Calls one of the app's own routes. Throws an ApiError with the server's reason when it refuses. A body makes it a POST unless another method is named. */
export async function api<T = Record<string, unknown>>(path: string, options: { body?: unknown; signal?: AbortSignal; method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE' } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError('The connection dropped. Check your internet and try again.', 0);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    /* an empty answer is fine when everything went well */
  }
  if (!response.ok) {
    const reason = (data ?? {}) as { error?: string; field?: string };
    throw new ApiError(reason.error || (response.status === 401 ? 'Sign in first.' : 'Something went wrong. Try again.'), response.status, reason.field);
  }
  return (data ?? {}) as T;
}

export interface UploadedFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: string;
}

/** Small enough to go up in one request. Bigger files travel in pieces. */
const ONE_REQUEST = 2.5 * 1024 * 1024;

/** Sends a file and gives back what the server stored. `progress` goes from 0 to 1. */
export async function upload(file: File, kind: 'image' | 'model' | 'document' | 'gcode', progress?: (fraction: number) => void): Promise<UploadedFile> {
  if (file.size <= ONE_REQUEST) {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    const response = await fetch('/api/files', { method: 'POST', body: form, credentials: 'same-origin' });
    const data = (await response.json().catch(() => ({}))) as { file?: UploadedFile; error?: string };
    if (!response.ok || !data.file) throw new ApiError(data.error || 'The file could not be uploaded.', response.status);
    progress?.(1);
    return data.file;
  }
  const begun = await api<{ id: string; chunkBytes: number }>('/api/files/chunk?action=begin', { body: { kind, name: file.name, size: file.size } });
  const piece = Math.min(begun.chunkBytes, 2.5 * 1024 * 1024);
  const total = Math.ceil(file.size / piece);
  for (let index = 0; index < total; index++) {
    const response = await fetch(`/api/files/chunk?action=append&id=${begun.id}&index=${index}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file.slice(index * piece, (index + 1) * piece),
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) throw new ApiError(data.error || 'A piece of the file did not arrive. Try again.', response.status);
    progress?.((index + 1) / (total + 1));
  }
  const finished = await api<{ file: UploadedFile }>('/api/files/chunk?action=finish', { body: {} });
  progress?.(1);
  return finished.file;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d ago`;
  return formatDate(iso);
}

export function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}
