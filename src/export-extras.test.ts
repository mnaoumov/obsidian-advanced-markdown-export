import type { TAbstractFile as TAbstractFileOriginal } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import dedent from 'dedent';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { ExportedFileInfo } from './export-extras.ts';

import { DependencyResolver } from './dependency-resolver.ts';
import {
  appendExportLogLine,
  buildContextReadme,
  buildExportLogLine,
  buildMessageText,
  describeExportedFiles,
  getFormatDescription,
  MAX_LISTED_NAMES,
  pickReadmePath
} from './export-extras.ts';
import { ExportForest } from './export-forest.ts';
import {
  ExportFormat,
  PluginSettings
} from './plugin-settings.ts';

const NOW = new Date(2026, 11, 4, 9, 5);

const NOTE_A: ExportedFileInfo = {
  isNote: true,
  isRoot: true,
  name: 'Trip plan',
  outputPath: 'Trips/Trip plan.md',
  size: 1000,
  withOutputPath: null
};

const NOTE_B: ExportedFileInfo = {
  isNote: true,
  isRoot: false,
  name: 'Hotel',
  outputPath: 'Hotel.md',
  size: 500,
  withOutputPath: 'Trips/Trip plan.md'
};

const IMAGE: ExportedFileInfo = {
  isNote: false,
  isRoot: false,
  name: 'map.png',
  outputPath: 'Trips/map.png',
  size: 2048,
  withOutputPath: 'Trips/Trip plan.md'
};

describe('buildContextReadme', () => {
  it('should list notes and attachments, each linked and saying where it came from', () => {
    expect(buildContextReadme({ bundleName: 'Trip', files: [NOTE_A, IMAGE, NOTE_B], now: NOW })).toBe(
      dedent`
        # Trip

        Exported from Obsidian on 2026-12-04 09:05. It holds 2 notes and 1 attachment.

        ## Notes

        - [Trip plan](<Trips/Trip plan.md>) - picked for export
        - [Hotel](<Hotel.md>) - included with [Trip plan](<Trips/Trip plan.md>)

        ## Attachments

        - [map.png](<Trips/map.png>) - included with [Trip plan](<Trips/Trip plan.md>)\n
      `
    );
  });

  it('should escape brackets in a link text', () => {
    const bracketed: ExportedFileInfo = { ...NOTE_A, name: 'Trip [1]', outputPath: 'Trip [1].md' };
    expect(buildContextReadme({ bundleName: 'Trip', files: [bracketed], now: NOW })).toContain('- [Trip \\[1\\]](<Trip [1].md>) - picked for export');
  });

  it('should leave out an empty section, and name a file it came with that is not exported by its path', () => {
    const orphan: ExportedFileInfo = { ...NOTE_B, withOutputPath: 'Gone.md' };
    expect(buildContextReadme({ bundleName: 'One', files: [orphan], now: NOW })).toBe(
      dedent`
        # One

        Exported from Obsidian on 2026-12-04 09:05. It holds 1 note.

        ## Notes

        - [Hotel](<Hotel.md>) - included with [Gone.md](<Gone.md>)\n
      `
    );
  });

  it('should list attachments alone when no note is exported', () => {
    const picked: ExportedFileInfo = { ...IMAGE, isRoot: true, withOutputPath: null };
    expect(buildContextReadme({ bundleName: 'Map', files: [picked], now: NOW })).toContain('0 notes and 1 attachment');
    expect(buildContextReadme({ bundleName: 'Map', files: [picked], now: NOW })).not.toContain('## Notes');
  });
});

describe('buildMessageText', () => {
  it('should describe a Markdown bundle by its counts and size, list its notes and point at the README', () => {
    expect(buildMessageText({ bundleName: 'Trip', files: [NOTE_A, IMAGE, NOTE_B], formatDescription: null, now: NOW, readmePath: 'README.md' }))
      .toBe(
        dedent`
          Attached: Trip, 2 notes and 1 attachment (3.5 KB), exported from Obsidian on 2026-12-04.

          Notes:
          - Trip plan
          - Hotel

          README.md inside says what each file is.
        `
      );
  });

  it('should describe a book by its format and leave out the README line', () => {
    expect(buildMessageText({ bundleName: 'Trip', files: [NOTE_A], formatDescription: 'an EPUB book', now: NOW, readmePath: null })).toBe(
      dedent`
        Attached: Trip, an EPUB book of 1 note, exported from Obsidian on 2026-12-04.

        Notes:
        - Trip plan
      `
    );
  });

  it('should count the notes past the listed ones, and skip the list when there is no note', () => {
    const notes = Array.from({ length: MAX_LISTED_NAMES + 2 }, (_, index): ExportedFileInfo => ({ ...NOTE_B, name: `Note ${String(index)}` }));
    const text = buildMessageText({ bundleName: 'Many', files: notes, formatDescription: null, now: NOW, readmePath: null });
    expect(text).toContain(`- Note ${String(MAX_LISTED_NAMES - 1)}\n- and 2 more`);
    expect(text).not.toContain(`- Note ${String(MAX_LISTED_NAMES)}`);
    expect(buildMessageText({ bundleName: 'Map', files: [IMAGE], formatDescription: null, now: NOW, readmePath: null })).not.toContain('Notes:');
  });
});

describe('buildExportLogLine', () => {
  it('should say when, how, which files and to whom', () => {
    expect(buildExportLogLine({ fileNames: ['Trip.md', 'map.png'], formatDescription: 'a ZIP archive', now: NOW, receiver: ' Ann ' }))
      .toBe('- 2026-12-04 09:05: exported as a ZIP archive with 2 files (Trip.md, map.png), sent to Ann');
  });

  it('should leave out an empty receiver and count the files past the listed ones', () => {
    const names = Array.from({ length: MAX_LISTED_NAMES + 1 }, (_, index) => `${String(index)}.md`);
    const line = buildExportLogLine({ fileNames: names, formatDescription: 'PDF', now: NOW, receiver: '' });
    expect(line).toMatch(/9\.md and 1 more\)$/);
    expect(buildExportLogLine({ fileNames: ['A.md'], formatDescription: 'PDF', now: NOW, receiver: '' })).toBe('- 2026-12-04 09:05: exported as PDF with 1 file (A.md)');
  });
});

describe('appendExportLogLine', () => {
  const LINE = '- new';

  it('should start the log at the end of a note that has none', () => {
    expect(appendExportLogLine('Body\n\n', LINE)).toBe('Body\n\n## Export log\n\n- new\n');
    expect(appendExportLogLine('', LINE)).toBe('## Export log\n\n- new\n');
  });

  it('should add after the last line of an existing log at the end', () => {
    expect(appendExportLogLine('Body\n\n## Export log\n\n- old\n', LINE)).toBe('Body\n\n## Export log\n\n- old\n- new\n');
    expect(appendExportLogLine('## Export log\n- old', LINE)).toBe('## Export log\n- old\n- new\n');
  });

  it('should fill an empty log heading', () => {
    expect(appendExportLogLine('## Export log\n', LINE)).toBe('## Export log\n\n- new\n');
  });

  it('should keep a following section apart', () => {
    expect(appendExportLogLine('## Export log\n\n- old\n\n## Later\ntext', LINE)).toBe('## Export log\n\n- old\n- new\n\n## Later\ntext');
    expect(appendExportLogLine('## Export log\n## Later', LINE)).toBe('## Export log\n\n- new\n\n## Later');
  });
});

describe('pickReadmePath', () => {
  it('should take README.md when it is free', () => {
    expect(pickReadmePath(['Note.md', 'Sub/README.md'])).toBe('README.md');
  });

  it('should move aside from a README the bundle already has, ignoring case', () => {
    expect(pickReadmePath(['readme.md'])).toBe('README (export).md');
    expect(pickReadmePath(['README.md', 'README (export).md'])).toBe('README (export 2).md');
  });
});

describe('describeExportedFiles', () => {
  it('should name each file as it lands in the bundle, with the file it came along with', async () => {
    const app = App.createConfigured__();
    const settings = new PluginSettings();
    settings.shouldCheckLinkedNotesByDefault = true;
    app.vault.createSync__('map.png', 'png');
    app.vault.createSync__('B.md', '# B');
    app.vault.createSync__('A.md', '![[map.png]]\nSee [[B]].');
    const forest = new ExportForest({
      resolver: new DependencyResolver({ app: app.asOriginalType__(), settings }),
      roots: [castTo<TAbstractFileOriginal>(app.vault.getFileByPath('A.md')?.asOriginalType__())],
      settings
    });
    await forest.expand(forest.getRootIds()[0] ?? '');
    const files = forest.getExportFiles().filter((file) => file.path !== 'B.md');

    expect(describeExportedFiles({ files, forest, outputPaths: new Map([['A.md', 'Trip.md']]) })).toEqual([
      { isNote: true, isRoot: true, name: 'Trip', outputPath: 'Trip.md', size: 23, withOutputPath: null },
      { isNote: false, isRoot: false, name: 'map.png', outputPath: 'map.png', size: 3, withOutputPath: 'Trip.md' }
    ]);

    const withoutRoot = describeExportedFiles({ files: forest.getExportFiles().filter((file) => file.path === 'B.md'), forest, outputPaths: new Map() });
    expect(withoutRoot).toEqual([{ isNote: true, isRoot: false, name: 'B', outputPath: 'B.md', size: 3, withOutputPath: null }]);
  });
});

describe('getFormatDescription', () => {
  it('should name each format, and a Markdown bundle by whether it is zipped', () => {
    expect(getFormatDescription({ format: ExportFormat.Markdown, shouldCreateZip: false })).toBe('a Markdown folder');
    expect(getFormatDescription({ format: ExportFormat.Markdown, shouldCreateZip: true })).toBe('a ZIP archive');
    expect(getFormatDescription({ format: ExportFormat.Epub, shouldCreateZip: true })).toBe('an EPUB book');
    expect(getFormatDescription({ format: ExportFormat.Pdf, shouldCreateZip: false })).toBe('a PDF document');
  });
});
