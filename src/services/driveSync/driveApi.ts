import { type DriveDataExport } from '@/db/schema';
import { DriveHttpError, fetchWithTimeout } from './http';

const DRIVE_FOLDER_NAME = 'SpaceTabs_Data';
const DATA_FILE_NAME = 'data.json';

export interface DriveFileMetadata {
  fileId: string;
  md5Checksum?: string;
  modifiedTime?: string;
}

export function createHttpError(
  action: string,
  status: number,
  reason?: string,
  detail?: string
): DriveHttpError {
  return new DriveHttpError(action, status, reason, detail);
}

async function parseDriveHttpError(action: string, res: Response): Promise<DriveHttpError> {
  let reason: string | undefined;
  let detail: string | undefined;
  try {
    const text = await res.text();
    if (text) {
      const parsed = JSON.parse(text);
      reason = parsed?.error?.errors?.[0]?.reason;
      detail = parsed?.error?.message;
    }
  } catch {}
  return new DriveHttpError(action, res.status, reason, detail);
}

/**
 * Lightweight metadata check (5 Drive quota units) for a known `fileId`.
 * Returns `null` if the file was deleted (404) or moved to Google Drive Trash (`trashed === true`).
 */
export async function getFileMeta(
  token: string,
  fileId: string
): Promise<DriveFileMetadata | null> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?fields=id,name,md5Checksum,modifiedTime,trashed`;

  const res = await fetchWithTimeout(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    throw await parseDriveHttpError('Failed to check Drive file metadata', res);
  }

  const data = await res.json();
  if (!data?.id || data.trashed === true) {
    return null;
  }

  return {
    fileId: data.id,
    md5Checksum: typeof data.md5Checksum === 'string' ? data.md5Checksum : undefined,
    modifiedTime: data.modifiedTime,
  };
}

/**
 * Ensures the dedicated `SpaceTabs_Data` folder exists in Google Drive.
 * Verifies `cachedFolderId` via a 5-unit metadata read first when available,
 * falling back to deterministic `orderBy=createdTime` folder lookup or creation.
 */
export async function ensureDriveFolder(
  token: string,
  cachedFolderId?: string,
  cachedFolderUrl?: string
): Promise<{ folderId: string; folderUrl: string }> {
  if (cachedFolderId) {
    const checkUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cachedFolderId
    )}?fields=id,name,webViewLink,trashed`;
    const checkRes = await fetchWithTimeout(checkUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (checkRes.ok) {
      const existing = await checkRes.json();
      if (existing?.id && existing.trashed !== true) {
        const folderUrl =
          existing.webViewLink ||
          cachedFolderUrl ||
          `https://drive.google.com/drive/folders/${existing.id}`;
        return { folderId: existing.id, folderUrl };
      }
    } else if (checkRes.status !== 404) {
      throw await parseDriveHttpError('Failed to verify Drive folder', checkRes);
    }
  }

  const query = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&orderBy=createdTime&fields=files(id,name,webViewLink)`;

  const searchRes = await fetchWithTimeout(searchUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!searchRes.ok) {
    throw await parseDriveHttpError('Failed to locate Drive folder', searchRes);
  }

  const searchData = await searchRes.json();
  if (searchData.files && searchData.files.length > 0) {
    const existing = searchData.files[0];
    const folderUrl =
      existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`;
    return { folderId: existing.id, folderUrl };
  }

  const createRes = await fetchWithTimeout('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      description: 'Dedicated SpaceTabs workspace cloud sync folder',
    }),
  });

  if (!createRes.ok) {
    throw await parseDriveHttpError('Failed to create Drive folder', createRes);
  }

  const created = await createRes.json();
  const folderUrl = `https://drive.google.com/drive/folders/${created.id}`;
  return { folderId: created.id, folderUrl };
}

/**
 * Finds the canonical `data.json` file inside `SpaceTabs_Data` (ordered by `createdTime`
 * so multiple devices deterministically converge on the oldest file if duplicates exist).
 */
export async function findDataFile(
  token: string,
  folderId: string
): Promise<DriveFileMetadata | null> {
  const query = encodeURIComponent(
    `name = '${DATA_FILE_NAME}' and '${folderId}' in parents and trashed = false`
  );
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&orderBy=createdTime&fields=files(id,name,md5Checksum,modifiedTime,size)`;

  const res = await fetchWithTimeout(searchUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw await parseDriveHttpError('Failed to check Drive data.json', res);
  }

  const data = await res.json();
  if (data.files && data.files.length > 0) {
    if (data.files.length > 1) {
      console.warn(
        `[SpaceTabs] Multiple data.json files (${data.files.length}) detected in SpaceTabs_Data; using oldest canonical file.`
      );
    }
    const chosen = data.files[0];
    return {
      fileId: chosen.id,
      md5Checksum: typeof chosen.md5Checksum === 'string' ? chosen.md5Checksum : undefined,
      modifiedTime: chosen.modifiedTime,
    };
  }
  return null;
}

/**
 * Downloads and parses `data.json` content from Google Drive (200 quota units).
 */
export async function downloadRemoteData(token: string, fileId: string): Promise<DriveDataExport> {
  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media`;
  const res = await fetchWithTimeout(downloadUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw await parseDriveHttpError('Failed to download data.json', res);
  }

  const rawText = await res.text();
  try {
    return JSON.parse(rawText) as DriveDataExport;
  } catch {
    throw new Error(
      'Remote data.json in Google Drive contains invalid JSON. Use Push to Drive to overwrite it with your local workspaces.'
    );
  }
}

/**
 * Uploads `DriveDataExport` to Google Drive (50 quota units) and returns updated `md5Checksum` metadata.
 */
export async function uploadDataToDrive(
  token: string,
  folderId: string,
  fileId: string | null,
  payload: DriveDataExport
): Promise<DriveFileMetadata> {
  const jsonContent = JSON.stringify(payload, null, 2);

  if (fileId) {
    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
      fileId
    )}?uploadType=media&fields=id,md5Checksum,modifiedTime`;
    const res = await fetchWithTimeout(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: jsonContent,
    });

    if (!res.ok) {
      throw await parseDriveHttpError('Failed to update data.json', res);
    }

    const data = await res.json();
    return {
      fileId: data.id || fileId,
      md5Checksum: typeof data.md5Checksum === 'string' ? data.md5Checksum : undefined,
      modifiedTime: data.modifiedTime,
    };
  }

  const boundary = '-------SpaceTabsMultipartBoundary' + Math.random().toString(36).substring(2);
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadata = {
    name: DATA_FILE_NAME,
    parents: [folderId],
    mimeType: 'application/json',
    description: 'SpaceTabs workspace synchronized backup file',
  };

  const multipartRequestBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json\r\n\r\n' +
    jsonContent +
    closeDelimiter;

  const createUrl =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum,modifiedTime';
  const res = await fetchWithTimeout(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartRequestBody,
  });

  if (!res.ok) {
    throw await parseDriveHttpError('Failed to create data.json in Drive', res);
  }

  const created = await res.json();
  return {
    fileId: created.id,
    md5Checksum: typeof created.md5Checksum === 'string' ? created.md5Checksum : undefined,
    modifiedTime: created.modifiedTime,
  };
}
