import { PathSettings } from '@mnaoumov/obsidian-lib/path-settings';
import {
  describe,
  expect,
  it
} from 'vitest';

import { convertLegacyIgnoredFolder } from './legacy-ignored-folders.ts';

function isIgnored(entry: string, path: string): boolean {
  const converted = convertLegacyIgnoredFolder(entry);
  if (converted === null) {
    return false;
  }
  const pathSettings = new PathSettings();
  pathSettings.excludePaths = [converted];
  return pathSettings.isPathIgnored(path);
}

describe('convertLegacyIgnoredFolder', () => {
  it('should keep a plain folder as it is', () => {
    expect(convertLegacyIgnoredFolder('Archive/Old')).toBe('Archive/Old');
  });

  it('should drop trailing slashes', () => {
    expect(convertLegacyIgnoredFolder('Archive//')).toBe('Archive');
  });

  it('should drop leading slashes', () => {
    expect(convertLegacyIgnoredFolder('/Archive')).toBe('Archive');
  });

  it('should drop an entry that matched nothing', () => {
    expect(convertLegacyIgnoredFolder('')).toBeNull();
    expect(convertLegacyIgnoredFolder('/')).toBeNull();
  });

  it('should escape the characters PathSettings reads as a glob', () => {
    expect(convertLegacyIgnoredFolder(String.raw`a*b?c[d]\e`)).toBe(String.raw`a\*b\?c\[d]\\e`);
  });

  it('should keep matching the literal folder after conversion', () => {
    expect(isIgnored('Notes [old]*', 'Notes [old]*/A.md')).toBe(true);
    expect(isIgnored('Notes [old]*', 'Notes o/A.md')).toBe(false);
    expect(isIgnored('Archive/', 'Archive/B.md')).toBe(true);
    expect(isIgnored('Arch', 'Archive/B.md')).toBe(false);
  });
});
