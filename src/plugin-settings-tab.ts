import type { SettingDefinitionItem } from 'obsidian';

import { PluginSettingsTabBase } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';

import type { PluginSettings } from './plugin-settings.ts';

import {
  getExportFormatOptions,
  getExportLayoutOptions
} from './export-formats.ts';
import {
  AfterExportAction,
  DanglingLinkAction,
  NoteTitleSource,
  PdfPageSize
} from './plugin-settings.ts';

/**
 * The **Note title** dropdown's options, in the order the dropdown lists them.
 */
const NOTE_TITLE_SOURCE_OPTIONS: readonly (readonly [NoteTitleSource, string])[] = [
  [NoteTitleSource.HeadingTitleFileName, 'Leading heading, then title property, then file name'],
  [NoteTitleSource.TitleHeadingFileName, 'Title property, then leading heading, then file name'],
  [NoteTitleSource.HeadingFileName, 'Leading heading, then file name'],
  [NoteTitleSource.TitleFileName, 'Title property, then file name'],
  [NoteTitleSource.FileName, 'File name'],
  [NoteTitleSource.None, 'No added title']
];

export class PluginSettingsTab extends PluginSettingsTabBase<PluginSettings> {
  protected override getSettingDefinitionItems(): SettingDefinitionItem[] {
    return [
      this.settingEx({
        desc: 'What happens once an export is written. The notice that reports it offers Open and Show in folder either way.',
        name: 'After export',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            const map = new Map<AfterExportAction, string>([
              [AfterExportAction.DoNothing, 'Do nothing'],
              [AfterExportAction.Open, 'Open the result'],
              [AfterExportAction.ShowInFolder, 'Show it in its folder']
            ]);
            typedDropdown.addOptions(map);
            this.bind({ propertyName: 'afterExportAction', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'What happens to a link pointing at a file you left out of the export.',
        name: 'Dangling links',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            const map = new Map<DanglingLinkAction, string>([
              [DanglingLinkAction.KeepAsIs, 'Keep as is'],
              [DanglingLinkAction.Remove, 'Remove the link and its text'],
              [DanglingLinkAction.ReplaceWithDisplayText, 'Replace with its display text']
            ]);
            typedDropdown.addOptions(map);
            this.bind({ propertyName: 'danglingLinkAction', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'The format the export dialog starts on. You can still switch it there for one export. PDF on a phone needs Obsidian 1.15.0 or later.',
        name: 'Export format',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            typedDropdown.addOptions(getExportFormatOptions());
            this.bind({ propertyName: 'exportFormat', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'Where the files land inside a Markdown bundle. You can still switch it in the export dialog for one export.',
        name: 'Layout',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            typedDropdown.addOptions(getExportLayoutOptions());
            this.bind({ propertyName: 'exportLayout', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'The name each exported file takes, without its extension. Tokens: {{fileName}}, {{folderName}}, {{noteFileName}}, {{noteTitle}} and {{date:YYYY-MM-DD}}. It also names an EPUB or PDF, and a copy made with Export a renamed copy.',
        name: 'File name pattern',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({ propertyName: 'fileNamePattern', valueComponent: text });
          });
        }
      }),
      this.settingEx({
        desc: 'Files matching these are never offered as dependencies. One vault-relative path, folder, glob or /regular expression/ per line, such as Archive, **/*.canvas or /draft\\.md$/. In a glob, * is part of a name, ** any folders, ? one character and [abc] one of them; a glob with no / matches a name in any folder. Letter case is ignored.',
        name: 'Ignored folders',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({ propertyName: 'ignoredFolders', valueComponent: multipleText });
          });
        }
      }),
      this.settingEx({
        desc: 'Notes carrying these tags are never offered as dependencies.',
        name: 'Ignored tags',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({ propertyName: 'ignoredTags', valueComponent: multipleText });
          });
        }
      }),
      this.settingEx({
        desc: 'A safety cap on how deep the tree may grow. This is not the depth control - depth is driven by which notes you tick. The cap only stops a pathological graph expanding without bound.',
        name: 'Maximum traversal depth',
        render: (setting) => {
          setting.addNumber(($number) => {
            this.bind({ propertyName: 'maxTraversalDepth', valueComponent: $number });
          });
        }
      }),
      this.settingEx({
        desc: 'Where the title a PDF or an EPUB shows above each note comes from: the first source the note has wins. The leading heading is a level-1 heading that opens the note. The title is shown once: when the leading heading already says it, no heading is added. A note whose file name, title property and leading heading disagree is named in the completion notice.',
        name: 'Note title',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            typedDropdown.addOptions(new Map(NOTE_TITLE_SOURCE_OPTIONS));
            this.bind({ propertyName: 'noteTitleSource', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'Where bundles are written. Leave empty to be asked every time.',
        name: 'Output folder',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({ propertyName: 'outputFolderPath', valueComponent: text });
          });
        }
      }),
      this.settingEx({
        desc: 'The paper size of a PDF export.',
        name: 'PDF page size',
        render: (setting) => {
          setting.addTypedDropdown((typedDropdown) => {
            const pageSizes = [PdfPageSize.A3, PdfPageSize.A4, PdfPageSize.A5, PdfPageSize.Legal, PdfPageSize.Letter, PdfPageSize.Tabloid];
            typedDropdown.addOptions(new Map(pageSizes.map((pageSize) => [pageSize, pageSize])));
            this.bind({ propertyName: 'pdfPageSize', valueComponent: typedDropdown });
          });
        }
      }),
      this.settingEx({
        desc: 'The code block languages that are rendered when Render plugin code blocks is on.',
        name: 'Rendered code block languages',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({ propertyName: 'renderedCodeBlockLanguages', valueComponent: multipleText });
          });
        }
      }),
      this.settingEx({
        desc: 'An embedded image is part of the note, so it arrives checked.',
        name: 'Check attachments by default',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldCheckAttachmentsByDefault', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'A linked note is a separate document, and pulling it in pulls in its dependencies too - so it arrives unchecked.',
        name: 'Check linked notes by default',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldCheckLinkedNotesByDefault', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Compress the bundle into a single .zip instead of writing a folder.',
        name: 'Create a ZIP archive',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldCreateZip', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'When a folder is the export root, also take the notes of its subfolders as roots.',
        name: 'Include subfolders',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldIncludeSubfolders', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'After each export, add a line under ## Export log at the end of the note you exported: when, as what, which files and who it was for. The export dialog then asks who it is for. Not added for a folder or the whole vault.',
        name: 'Log exports in the note',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldLogExports', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Also offer the notes that link to a note, beside the ones it links to. They arrive unchecked; tick one to include it.',
        name: 'Offer backlinks',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldOfferBacklinks', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Replace each plugin code block, such as a query, with what it renders, so a reader without the plugin sees the result instead of the query.',
        name: 'Render plugin code blocks',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldRenderPluginCodeBlocks', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Treat an embedded markdown note as an attachment rather than a linked note, so it inherits the attachment default.',
        name: 'Treat embeds as attachments',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldTreatEmbedsAsAttachments', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Add a README.md at the top of a Markdown bundle that lists each file and says what it is, so the reader can tell the notes from what came along with them.',
        name: 'Write a README into the bundle',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'shouldWriteContextReadme', valueComponent: toggle });
          });
        }
      })
    ];
  }
}
