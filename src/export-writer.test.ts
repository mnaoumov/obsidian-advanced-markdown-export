import type {
  CachedMetadata,
  TFile as TFileOriginal
} from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  App,
  MarkdownRenderer
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { ExportTarget } from './export-writer.ts';

import { exportBundle } from './export-writer.ts';
import {
  DanglingLinkAction,
  PluginSettings
} from './plugin-settings.ts';

/**
 * Keeps whatever it is handed, so a test can assert on the bundle rather than on the filesystem.
 */
class RecordingExportTarget implements ExportTarget {
  public finishCount = 0;
  public readonly writtenFiles = new Map<string, Uint8Array>();

  public finish(): Promise<void> {
    this.finishCount++;
    return noopAsync();
  }

  public writeFile(relativePath: string, data: Uint8Array): Promise<void> {
    this.writtenFiles.set(relativePath, data);
    return noopAsync();
  }
}

describe('exportBundle', () => {
  let app: App;
  let settings: PluginSettings;
  let target: RecordingExportTarget;

  beforeEach(() => {
    app = App.createConfigured__();
    settings = new PluginSettings();
    target = new RecordingExportTarget();
  });

  /**
   * An attachment has to go in through `createBinary`: the in-memory adapter keeps text and binary in
   * separate stores, and the writer reads an attachment with `readBinary`.
   */
  async function createBinaryFile(path: string, content: string): Promise<TFileOriginal> {
    const encoded = new TextEncoder().encode(content);
    const buffer = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(buffer).set(encoded);
    const file = await app.vault.createBinary(path, buffer);
    return castTo<TFileOriginal>(file.asOriginalType__());
  }

  function createFile(path: string, content = ''): TFileOriginal {
    return castTo<TFileOriginal>(app.vault.createSync__(path, content).asOriginalType__());
  }

  async function exportFiles(files: TFileOriginal[]): Promise<void> {
    await exportBundle({
      app: app.asOriginalType__(),
      files,
      settings,
      target
    });
  }

  function getWrittenText(path: string): string {
    const data = target.writtenFiles.get(path);

    if (!data) {
      throw new Error(`Nothing written at ${path}`);
    }

    return new TextDecoder().decode(data);
  }

  it('should keep every vault-relative path, which is what keeps the links valid', async () => {
    app.vault.createFolderSync__('Example');
    app.vault.createFolderSync__('Example/Attachments');
    const attachment = await createBinaryFile('Example/Attachments/A1.png', 'a1');
    const note = createFile('Example/A.md', '![[Example/Attachments/A1.png]]');

    await exportFiles([note, attachment]);

    expect([...target.writtenFiles.keys()]).toEqual([
      'Example/A.md',
      'Example/Attachments/A1.png'
    ]);
  });

  it('should finish the bundle exactly once', async () => {
    await exportFiles([createFile('A.md', '# A')]);

    expect(target.finishCount).toBe(1);
  });

  it('should copy an attachment byte for byte', async () => {
    const attachment = await createBinaryFile('A1.png', 'raw-bytes');

    await exportFiles([attachment]);

    expect(getWrittenText('A1.png')).toBe('raw-bytes');
  });

  /*
   * The near-identity case, and the reason vault-relative paths are preserved rather than flattened: a
   * link between two included files needs no rewriting at all.
   */
  it('should leave a link between two included files exactly as written', async () => {
    settings.danglingLinkAction = DanglingLinkAction.Remove;
    const target1 = createFile('B.md', '# B');
    const note = createFile('A.md', 'See [[B]] for more.');

    await exportFiles([note, target1]);

    expect(getWrittenText('A.md')).toBe('See [[B]] for more.');
  });

  it('should leave an unresolved link alone whatever the policy says', async () => {
    settings.danglingLinkAction = DanglingLinkAction.Remove;
    const note = createFile('A.md', 'See [[Missing]].');

    await exportFiles([note]);

    expect(getWrittenText('A.md')).toBe('See [[Missing]].');
  });

  describe('a link pointing out of the export', () => {
    async function exportWithout(content: string): Promise<string> {
      createFile('B.md', '# B');
      const note = createFile('A.md', content);
      await exportFiles([note]);
      return getWrittenText('A.md');
    }

    it('should keep it as is by default', async () => {
      expect(await exportWithout('See [[B]] for more.')).toBe('See [[B]] for more.');
    });

    it('should remove it entirely when asked to', async () => {
      settings.danglingLinkAction = DanglingLinkAction.Remove;

      expect(await exportWithout('See [[B]] for more.')).toBe('See  for more.');
    });

    it('should leave the display text behind when asked to', async () => {
      settings.danglingLinkAction = DanglingLinkAction.ReplaceWithDisplayText;

      expect(await exportWithout('See [[B|the other note]] for more.')).toBe('See the other note for more.');
    });

    /*
     * `Reference.displayText` is optional in the API, but the parser reports one for every wikilink, body and
     * frontmatter alike, aliased or not. So the fallback to the link path is reached only by taking the
     * display text off the parsed frontmatter link here.
     */
    it('should fall back to the link path when the link carries no display text', async () => {
      settings.danglingLinkAction = DanglingLinkAction.ReplaceWithDisplayText;
      const computeMetadataAsync = app.metadataCache.computeMetadataAsync.bind(app.metadataCache);
      app.metadataCache.computeMetadataAsync = async (data: ArrayBuffer): Promise<CachedMetadata> => {
        const cache = await computeMetadataAsync(data);
        for (const link of cache.frontmatterLinks ?? []) {
          delete link.displayText;
        }
        return cache;
      };
      const exported = await exportWithout('---\nrelated: "[[B]]"\n---\n\nBody.');

      // Asserted by content rather than verbatim: rewriting a frontmatter value re-serializes the YAML.
      expect(exported).toContain('related: B');
      expect(exported).not.toContain('[[B]]');
    });

    it('should apply the policy to an embed too', async () => {
      settings.danglingLinkAction = DanglingLinkAction.Remove;

      expect(await exportWithout('Before ![[B]] after.')).toBe('Before  after.');
    });
  });

  describe('files that move or are renamed', () => {
    async function exportMoved(files: TFileOriginal[], outputPaths: Map<string, string>): Promise<void> {
      await exportBundle({
        app: app.asOriginalType__(),
        files,
        outputPaths,
        settings,
        target
      });
    }

    it('should write each file at its planned path, and keep the vault path for a file the plan leaves out', async () => {
      app.vault.createFolderSync__('Docs');
      const scan = await createBinaryFile('Docs/Scan.pdf', 'pdf');
      const other = await createBinaryFile('Other.png', 'png');

      await exportMoved([scan, other], new Map([['Docs/Scan.pdf', 'Passport - Scan.pdf']]));

      expect([...target.writtenFiles.keys()]).toEqual(['Passport - Scan.pdf', 'Other.png']);
    });

    it('should point a wikilink at the new full path, keeping the embed, the heading and the alias', async () => {
      app.vault.createFolderSync__('Example');
      const b = createFile('Example/B.md', '# B');
      const image = await createBinaryFile('Example/A1.png', 'a1');
      const note = createFile('Example/A.md', 'See [[B#Part|the other]] and [[B]].\n![[A1.png]]');

      await exportMoved(
        [note, b, image],
        new Map([
          ['Example/A.md', 'A.md'],
          ['Example/A1.png', 'Img/A1 copy.png'],
          ['Example/B.md', 'Notes - B.md']
        ])
      );

      expect(getWrittenText('A.md')).toBe('See [[Notes - B#Part|the other]] and [[Notes - B]].\n![[Img/A1 copy.png]]');
    });

    it('should point a markdown link at the new path relative to the linking note', async () => {
      app.vault.createFolderSync__('Example');
      const b = createFile('Example/B.md', '# B');
      const note = createFile('Example/A.md', 'See [the other](B.md#Part) and ![pic](B.md).');

      await exportMoved(
        [note, b],
        new Map([
          ['Example/A.md', 'Sub/A.md'],
          ['Example/B.md', 'Other/B copy.md']
        ])
      );

      expect(getWrittenText('Sub/A.md')).toBe('See [the other](<../Other/B copy.md#Part>) and ![pic](<../Other/B copy.md>).');
    });

    it('should point links of a file the plan leaves out at the vault path of a target it leaves out too', async () => {
      app.vault.createFolderSync__('Example');
      const b = createFile('Example/B.md', '# B');
      const moved = createFile('Moved.md', '# M');
      const note = createFile('Example/A.md', 'See [](B.md) and [[B]] and [[Moved]].');

      await exportMoved([note, b, moved], new Map([['Moved.md', 'Elsewhere/M.md']]));

      expect(getWrittenText('Example/A.md')).toBe('See [](<B.md>) and [[Example/B]] and [[Elsewhere/M]].');
    });

    it('should still apply the dangling-link policy to a link out of the export', async () => {
      settings.danglingLinkAction = DanglingLinkAction.Remove;
      createFile('Out.md', '# Out');
      const note = createFile('Example A.md', 'See [[Out]].');

      await exportMoved([note], new Map([['Example A.md', 'A.md']]));

      expect(getWrittenText('A.md')).toBe('See .');
    });
  });

  describe('a plugin code block', () => {
    const NOTE = 'Before\n```dataview\nLIST\n```\nAfter';

    beforeEach(() => {
      vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async (_app, _markdown, el) => {
        const paragraph = el.createEl('p', { text: 'See ' });
        paragraph.createEl('a', { href: 'B', text: 'B' });
        await noopAsync();
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should be left as written by default', async () => {
      const note = createFile('A.md', NOTE);

      await exportFiles([note]);

      expect(getWrittenText('A.md')).toBe(NOTE);
      expect(MarkdownRenderer.render).not.toHaveBeenCalled();
    });

    it('should be replaced by its rendered output, whose links then obey the dangling-link setting', async () => {
      settings.shouldRenderPluginCodeBlocks = true;
      settings.danglingLinkAction = DanglingLinkAction.ReplaceWithDisplayText;
      createFile('B.md', '# B');
      const note = createFile('A.md', NOTE);

      await exportFiles([note]);

      expect(getWrittenText('A.md')).toBe('Before\nSee B\nAfter');
    });
  });

  describe('progress and cancel', () => {
    it('should report each written file and say it was not cancelled', async () => {
      const files = [createFile('A.md', '# A'), createFile('B.md', '# B')];
      const progress: string[] = [];

      const result = await exportBundle({
        app: app.asOriginalType__(),
        files,
        onProgress: ({ processed, total }) => {
          progress.push(`${String(processed)}/${String(total)}`);
        },
        settings,
        target
      });

      expect(progress).toEqual(['1/2', '2/2']);
      expect(result).toEqual({ isCancelled: false, writtenCount: 2 });
    });

    /*
     * The bundle is still finished, so a ZIP holds the files written before the abort rather than
     * nothing at all.
     */
    it('should stop between files once aborted, keep what was written and still finish the bundle', async () => {
      const files = [createFile('A.md', '# A'), createFile('B.md', '# B'), createFile('C.md', '# C')];
      const abortController = new AbortController();

      const result = await exportBundle({
        abortSignal: abortController.signal,
        app: app.asOriginalType__(),
        files,
        onProgress: ({ processed }) => {
          if (processed === 2) {
            abortController.abort();
          }
        },
        settings,
        target
      });

      expect([...target.writtenFiles.keys()]).toEqual(['A.md', 'B.md']);
      expect(result).toEqual({ isCancelled: true, writtenCount: 2 });
      expect(target.finishCount).toBe(1);
    });
  });

  describe('extra files', () => {
    const README = { content: '# Bundle', path: 'README.md' };

    it('should write them after the last vault file', async () => {
      await exportBundle({
        app: app.asOriginalType__(),
        extraFiles: [README],
        files: [createFile('A.md', '# A')],
        settings,
        target
      });

      expect([...target.writtenFiles.keys()]).toEqual(['A.md', 'README.md']);
      expect(getWrittenText('README.md')).toBe('# Bundle');
    });

    it('should leave them out of a cancelled export, so they never describe missing files', async () => {
      const abortController = new AbortController();
      abortController.abort();

      await exportBundle({
        abortSignal: abortController.signal,
        app: app.asOriginalType__(),
        extraFiles: [README],
        files: [createFile('A.md', '# A')],
        settings,
        target
      });

      expect(target.writtenFiles.size).toBe(0);
      expect(target.finishCount).toBe(1);
    });
  });
});
