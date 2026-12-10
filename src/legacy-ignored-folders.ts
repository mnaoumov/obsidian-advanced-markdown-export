/**
 * @file
 *
 * Converts `Ignored folders` entries saved before the setting took the `PathSettings` syntax, so a saved entry keeps its
 * meaning.
 *
 * The old syntax read every entry as a literal folder path: trailing `/` dropped, an empty entry matching nothing, and a
 * file matched when its path started with the folder followed by `/`.
 */

/**
 * The version of the path entry syntax the saved `Ignored folders` are written in. Version 2 is `PathSettings`.
 */
export const PATH_ENTRY_SYNTAX_VERSION = 2;

/**
 * Converts one entry of the old syntax to a `PathSettings` plain-path entry of the same meaning, letter case aside, since
 * `PathSettings` always matches case-insensitively.
 *
 * @param entry - The entry as saved.
 * @returns The converted entry, or `null` for an entry that matched nothing.
 */
export function convertLegacyIgnoredFolder(entry: string): null | string {
  const normalized = entry.replace(/\/+$/u, '').replace(/^\/+/u, '');
  return normalized ? normalized.replaceAll(/[*?[\\]/gu, (char) => `\\${char}`) : null;
}
