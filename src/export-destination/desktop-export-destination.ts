import { noopAsync } from '@mnaoumov/typescript-lib/function';
import {
  mkdir,
  writeFile
} from 'node:fs/promises';
import {
  dirname,
  join
} from 'node:path';

import type { ExportTarget } from '../export-writer.ts';
import type {
  ExportDestination,
  ExportResultOpener,
  ResolvedExportFile,
  ResolvedExportTarget,
  ResolveExportFileParams,
  ResolveExportTargetParams
} from './export-destination.ts';

import { ZipExportTarget } from '../export-targets/zip-export-target.ts';

type DesktopExportDestinationResolveFileParams = ResolveExportFileParams;
type DesktopExportDestinationResolveTargetParams = ResolveExportTargetParams;

/**
 * Writes the bundle as a folder outside the vault, keeping each file's vault-relative path beneath it.
 */
class DesktopFolderExportTarget implements ExportTarget {
  public constructor(private readonly bundleFolderPath: string) {}

  public finish(): Promise<void> {
    // Each file is written as it arrives, so there is nothing left to do.
    return noopAsync();
  }

  public async writeFile(relativePath: string, data: Uint8Array): Promise<void> {
    await writeFileCreatingFolder(join(this.bundleFolderPath, relativePath), data);
  }
}

/**
 * Writes the bundle wherever the user points the system directory picker - the reason the plugin can hand
 * someone a folder that is not inside their vault.
 *
 * `window.electron` is unofficial API, fully typed by `obsidian-typings`. It needs no presence check here:
 * this module is only ever imported behind `Platform.isDesktopApp`, which is exactly the "running inside
 * Electron" test.
 */
export class DesktopExportDestination implements ExportDestination {
  /**
   * A single file gets the system SAVE dialog rather than the directory picker: the user names the file
   * and confirms an overwrite there, as with Obsidian's own **Export to PDF**.
   *
   * @param params - The parameters.
   * @returns The resolved file, or `null` when the user backed out.
   */
  public async resolveFile(params: DesktopExportDestinationResolveFileParams): Promise<null | ResolvedExportFile> {
    // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- The Electron dialogs are reached through the main window, which always has `electron`.
    const result = await window.electron.remote.dialog.showSaveDialog({
      defaultPath: params.extension === '' ? params.bundleName : `${params.bundleName}.${params.extension}`,
      filters: params.extension === '' ? [] : [{ extensions: [params.extension], name: params.formatName }],
      properties: ['showOverwriteConfirmation'],
      title: 'Choose where to write the export'
    });
    const filePath = result.canceled ? undefined : result.filePath;

    if (!filePath) {
      return null;
    }

    return {
      description: filePath,
      opener: createDesktopOpener(filePath),
      write: (data: Uint8Array): Promise<void> => writeFileCreatingFolder(filePath, data),
      writeSidecar: (extension: string, data: Uint8Array): Promise<void> => writeFileCreatingFolder(`${filePath}.${extension}`, data)
    };
  }

  public async resolveTarget(params: DesktopExportDestinationResolveTargetParams): Promise<null | ResolvedExportTarget> {
    // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- The Electron dialogs are reached through the main window, which always has `electron`.
    const result = await window.electron.remote.dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose where to write the export'
    });
    const directoryPath = result.canceled ? undefined : result.filePaths[0];

    if (directoryPath === undefined) {
      return null;
    }

    const bundlePath = join(directoryPath, params.bundleName);

    if (params.settings.shouldCreateZip) {
      const archivePath = `${bundlePath}.zip`;
      return {
        description: archivePath,
        opener: createDesktopOpener(archivePath),
        target: new ZipExportTarget({
          sink: (archive: Uint8Array): Promise<void> => writeFileCreatingFolder(archivePath, archive)
        })
      };
    }

    return {
      description: bundlePath,
      opener: createDesktopOpener(bundlePath),
      target: new DesktopFolderExportTarget(bundlePath)
    };
  }
}

/**
 * Opens a written path through Electron's `shell`, as Obsidian's own **Open in default app** and
 * **Show in system explorer** do. A folder opens in the file manager, a file in the app registered for its
 * type.
 *
 * `openPath` does not reject when it fails: it resolves with the error text, empty on success, so that is
 * turned into a rejection here for the caller to report.
 */
function createDesktopOpener(path: string): ExportResultOpener {
  return {
    open: async (): Promise<void> => {
      // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- Electron is reached through the main window, which always has `electron`.
      const errorMessage = await window.electron.remote.shell.openPath(path);
      if (errorMessage !== '') {
        throw new Error(errorMessage);
      }
    },
    showInFolder: (): Promise<void> => {
      // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- Electron is reached through the main window, which always has `electron`.
      window.electron.remote.shell.showItemInFolder(path);
      return noopAsync();
    }
  };
}

/**
 * Writes one file, creating its folder first - every desktop write path does, because nothing checks that
 * a chosen folder still exists.
 */
async function writeFileCreatingFolder(path: string, data: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}
