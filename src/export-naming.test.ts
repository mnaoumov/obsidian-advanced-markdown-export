import type {
  TAbstractFile as TAbstractFileOriginal,
  TFile as TFileOriginal
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import type {
  ExportPathPlan,
  NamingFile
} from './export-naming.ts';

import {
  applyNamePattern,
  findLinkingNote,
  findUnknownTokens,
  getFileNamingTokens,
  getRootNamingTokens,
  isIdentityPlan,
  planExportPaths,
  sanitizeFileName,
  splitExportPath
} from './export-naming.ts';
import { ExportLayout } from './plugin-settings.ts';

const NOW = new Date(2026, 11, 3, 9, 5);
const TOKENS = {
  fileName: 'Scan',
  folderName: 'Docs',
  noteFileName: 'Passport',
  noteTitle: 'Passport renewal'
};

describe('applyNamePattern', () => {
  it('should fill every token', () => {
    expect(applyNamePattern('{{noteTitle}} - {{noteFileName}} - {{folderName}} - {{fileName}}', TOKENS, NOW))
      .toBe('Passport renewal - Passport - Docs - Scan');
  });

  it('should fill the date with a format, or with YYYY-MM-DD when none is given', () => {
    expect(applyNamePattern('{{fileName}} {{date:YYYYMMDD}}', TOKENS, NOW)).toBe('Scan 20261203');
    expect(applyNamePattern('{{date}}', TOKENS, NOW)).toBe('2026-12-03');
  });

  it('should leave an unknown token as written', () => {
    expect(applyNamePattern('{{title}} {{fileName}}', TOKENS, NOW)).toBe('{{title}} Scan');
  });

  it('should turn characters no file system accepts into a dash', () => {
    expect(applyNamePattern('{{fileName}} {{date:HH:mm}}', TOKENS, NOW)).toBe('Scan 09-05');
  });

  it('should fall back on the file name when the pattern fills to nothing', () => {
    expect(applyNamePattern('  ', TOKENS, NOW)).toBe('Scan');
  });
});

describe('findUnknownTokens', () => {
  it('should list each unknown token once, and pass the date', () => {
    expect(findUnknownTokens('{{a}} {{date:YYYY}} {{fileName}} {{a}} {{b}}')).toEqual(['a', 'b']);
  });
});

describe('sanitizeFileName', () => {
  it('should drop the trailing dots and spaces Windows drops', () => {
    expect(sanitizeFileName(' a/b. . ')).toBe('a-b');
  });
});

describe('splitExportPath', () => {
  it('should split a path into folder, stem and extension', () => {
    expect(splitExportPath('a/b/c.d.png')).toEqual({ extension: 'png', folderPath: 'a/b', stem: 'c.d' });
    expect(splitExportPath('README')).toEqual({ extension: '', folderPath: '', stem: 'README' });
    expect(splitExportPath('.hidden')).toEqual({ extension: '', folderPath: '', stem: '.hidden' });
  });
});

describe('planExportPaths', () => {
  function plan(paths: string[], layout: ExportLayout, pattern = '{{fileName}}', overrides = new Map<string, string>()): ExportPathPlan {
    return planExportPaths({
      files: paths.map((path): NamingFile => ({ noteFileName: 'Note', noteTitle: 'Title', path })),
      layout,
      now: NOW,
      overrides,
      pattern,
      rootFolderName: 'Vault'
    });
  }

  function outputs(result: ExportPathPlan): string[] {
    return [...result.values()].map((planned) => planned.outputPath);
  }

  it('should keep every vault path by default, which is the identity plan', () => {
    const result = plan(['Example/A.md', 'Example/Attachments/A1.png'], ExportLayout.VaultStructure);

    expect(outputs(result)).toEqual(['Example/A.md', 'Example/Attachments/A1.png']);
    expect(isIdentityPlan(result)).toBe(true);
  });

  it('should remove the parent folders every file shares in the trimmed layout', () => {
    const result = plan(['Example/A.md', 'Example/Attachments/A1.png', 'Example/Sub/B.md'], ExportLayout.Trimmed);

    expect(outputs(result)).toEqual(['A.md', 'Attachments/A1.png', 'Sub/B.md']);
    expect(isIdentityPlan(result)).toBe(false);
  });

  it('should trim nothing when the files share no parent', () => {
    expect(outputs(plan(['A.md', 'Example/B.md'], ExportLayout.Trimmed))).toEqual(['A.md', 'Example/B.md']);
  });

  it('should put every file in one folder in the flat layout', () => {
    expect(outputs(plan(['Example/A.md', 'Example/Attachments/A1.png'], ExportLayout.Flat))).toEqual(['A.md', 'A1.png']);
  });

  it('should name files by the pattern, keeping their extension', () => {
    expect(outputs(plan(['Docs/Scan.pdf', 'README'], ExportLayout.Flat, '{{noteTitle}} - {{folderName}} - {{fileName}}')))
      .toEqual(['Title - Docs - Scan.pdf', 'Title - Vault - README']);
  });

  it('should take a name the user typed over the pattern, and fall back on the vault name for an empty one', () => {
    const overrides = new Map([['Docs/Back.pdf', ' '], ['Docs/Scan.pdf', 'Passport: front']]);

    expect(outputs(plan(['Docs/Scan.pdf', 'Docs/Back.pdf'], ExportLayout.VaultStructure, '{{noteTitle}}', overrides)))
      .toEqual(['Docs/Passport- front.pdf', 'Docs/Back.pdf']);
  });

  it('should tell equal names apart by their folders, nearest first, and mark them', () => {
    const result = plan(['X/Sub/A.png', 'Y/Sub/A.png', 'Z/B.png'], ExportLayout.Flat);

    expect(outputs(result)).toEqual(['X - Sub - A.png', 'Y - Sub - A.png', 'B.png']);
    expect([...result.values()].map((planned) => planned.isClash)).toEqual([true, true, false]);
  });

  it('should ignore case when it looks for a clash', () => {
    expect(outputs(plan(['X/a.png', 'Y/A.PNG'], ExportLayout.Flat))).toEqual(['X - a.png', 'Y - A.PNG']);
  });

  it('should give the vault name to a file at the root of a clash', () => {
    expect(outputs(plan(['A.png', 'X/A.png'], ExportLayout.Flat))).toEqual(['Vault - A.png', 'X - A.png']);
  });

  it('should add a number when the folders cannot tell two names apart, skipping a number already taken', () => {
    const overrides = new Map([['X/D.png', 'Fixed (2)']]);
    const result = plan(['X/A.png', 'X/B.png', 'X/C.png', 'X/D.png'], ExportLayout.VaultStructure, 'Fixed', overrides);

    expect(outputs(result)).toEqual(['X/Fixed.png', 'X/Fixed (3).png', 'X/Fixed (4).png', 'X/Fixed (2).png']);
  });

  it('should not pick a folder name that another file already has', () => {
    expect(outputs(plan(['X/A.png', 'Y/A.png', 'X - A.png'], ExportLayout.Flat)))
      .toEqual(['A.png', 'A (2).png', 'X - A.png']);
  });

  it('should name a sidecar after its pair, even when the pair is renamed', () => {
    const overrides = new Map([['Docs/Scan.pdf', 'Passport']]);
    const result = plan(['Docs/Scan.pdf', 'Docs/Scan.pdf.p7s', 'Docs/Scan.pdf.p7s.asc', 'Docs/Lone.sig'], ExportLayout.Flat, '{{fileName}}', overrides);

    expect(outputs(result)).toEqual(['Passport.pdf', 'Passport.pdf.p7s', 'Passport.pdf.p7s.asc', 'Lone.sig']);
    expect(result.get('Docs/Scan.pdf.p7s')?.sidecarOfPath).toBe('Docs/Scan.pdf');
    expect(result.get('Docs/Lone.sig')?.sidecarOfPath).toBeNull();
  });

  it('should carry a clash over to the sidecar of a clashing file', () => {
    const result = plan(['X/A.pdf', 'X/A.pdf.p7s', 'Y/A.pdf'], ExportLayout.Flat);

    expect(outputs(result)).toEqual(['X - A.pdf', 'X - A.pdf.p7s', 'Y - A.pdf']);
    expect(result.get('X/A.pdf.p7s')?.isClash).toBe(true);
  });
});

describe('naming tokens from the vault', () => {
  let app: App;

  beforeEach(() => {
    app = App.createConfigured__();
  });

  function getFile(path: string): TFileOriginal {
    return castTo<TFileOriginal>(app.vault.getFileByPath(path)?.asOriginalType__());
  }

  it('should take a note\'s own name and title, and the title property over the file name', async () => {
    app.vault.createFolderSync__('Docs');
    app.vault.createSync__('Docs/Passport.md', '---\ntitle: Passport renewal\n---\nBody');
    app.vault.createSync__('Untitled.md', '---\ntitle: 3\n---\nBody');
    await app.vault.createBinary('Docs/Scan.pdf', new ArrayBuffer(1));
    await app.vault.createBinary('Loose.pdf', new ArrayBuffer(1));
    const passport = getFile('Docs/Passport.md');

    expect(getFileNamingTokens(app.asOriginalType__(), passport, null)).toEqual({
      fileName: 'Passport',
      folderName: 'Docs',
      noteFileName: 'Passport',
      noteTitle: 'Passport renewal'
    });
    expect(getFileNamingTokens(app.asOriginalType__(), getFile('Docs/Scan.pdf'), passport)).toMatchObject({ noteFileName: 'Passport', noteTitle: 'Passport renewal' });
    expect(getFileNamingTokens(app.asOriginalType__(), getFile('Loose.pdf'), null)).toEqual({
      fileName: 'Loose',
      folderName: app.vault.getName(),
      noteFileName: 'Loose',
      noteTitle: 'Loose'
    });
    expect(getFileNamingTokens(app.asOriginalType__(), getFile('Untitled.md'), null).noteTitle).toBe('Untitled');
  });

  it('should find the note that links to a file, or none', async () => {
    await app.vault.createBinary('Scan.pdf', new ArrayBuffer(1));
    await app.vault.createBinary('Orphan.pdf', new ArrayBuffer(1));
    app.vault.createSync__('Other.md', 'No links');
    app.vault.createSync__('Note.md', '![[Scan.pdf]]');
    app.metadataCache.resolvedLinks = { 'Note.md': { 'Scan.pdf': 1 }, 'Other.md': {} };

    expect(findLinkingNote(app.asOriginalType__(), 'Scan.pdf')?.path).toBe('Note.md');
    expect(findLinkingNote(app.asOriginalType__(), 'Orphan.pdf')).toBeNull();
  });

  describe('getRootNamingTokens', () => {
    function getAbstractFile(path: string): TAbstractFileOriginal {
      if (path.endsWith('.md')) {
        return getFile(path);
      }

      const folder = path === '/' ? app.vault.getRoot() : app.vault.getFolderByPath(path);
      return castTo<TAbstractFileOriginal>(folder?.asOriginalType2__());
    }

    it('should name a multi-selection Export throughout', () => {
      app.vault.createSync__('A.md', '');
      app.vault.createSync__('B.md', '');

      expect(getRootNamingTokens(app.asOriginalType__(), [getAbstractFile('A.md'), getAbstractFile('B.md')]).fileName).toBe('Export');
      expect(getRootNamingTokens(app.asOriginalType__(), []).noteTitle).toBe('Export');
    });

    it('should name a folder after itself, inside its parent', () => {
      app.vault.createFolderSync__('Docs');
      app.vault.createFolderSync__('Docs/Legal');

      expect(getRootNamingTokens(app.asOriginalType__(), [getAbstractFile('Docs/Legal')])).toEqual({
        fileName: 'Legal',
        folderName: 'Docs',
        noteFileName: 'Legal',
        noteTitle: 'Legal'
      });
      expect(getRootNamingTokens(app.asOriginalType__(), [getAbstractFile('Docs')]).folderName).toBe(app.vault.getName());
      expect(getRootNamingTokens(app.asOriginalType__(), [getAbstractFile('/')]).fileName).toBe(app.vault.getName());
    });

    it('should name a note root after the note', () => {
      app.vault.createSync__('A.md', '');

      expect(getRootNamingTokens(app.asOriginalType__(), [getAbstractFile('A.md')]).fileName).toBe('A');
    });
  });
});
