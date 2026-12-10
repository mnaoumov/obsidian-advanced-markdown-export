# CHANGELOG

## 1.4.0

This release has 6 new features, 1 fix and 2 documentation changes. 9 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- rename the plugin to `Advanced Export` (formerly `Advanced Markdown Export`), keeping the id advanced-markdown-export
- **settings:** link the update notice straight to the repository changelog
- export PDF on a phone through the system print dialog
- show each note title once in a PDF or EPUB
- offer to open the export result after an export
- context README, message text to copy and an optional export log

### Fixed

- **settings:** match ignored folders through PathSettings, with globs and regular expressions

### Documentation

- **readme:** migrate to the four-audience skeleton with a demo film hero
- build the documentation site from the demo vault

## 1.3.0

This release has 4 new features, 1 fix and 4 documentation changes. 4 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- layout modes, a file name pattern and a renamed single-file export
- show export progress with a Cancel button that stops between files
- **epub:** take the book title, author, language and cover from the root note
- offer backlinks as optional rows in the export tree

### Fixed

- **deps:** float @mnaoumov/typescript-dev-toolkit to ^11.1.2

### Documentation

- **readme:** add the missing comma to the Debugging section
- write bare command names as code
- write command names as one code span
- say the Open demo vault command is desktop-only

## 1.2.1

This release has 3 documentation changes. 4 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### Documentation

- refresh the See also comparison with six more export plugins
- show Obsidian downloads and minimum Obsidian version badges
- **changelog:** regroup the published release notes for readers

## 1.2.0

This release has 2 new features, 1 fix and 2 documentation changes. 3 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- export a folder, a selection or the whole vault as EPUB or PDF
- render `Dataview` and Tasks code blocks into the export

### Fixed

- **pdf:** open the print popup with Obsidian 1.15.1's popup token

### Documentation

- make issue attachments optional and strongly encouraged
- link to the Obsidian resources page

## 1.1.0

This release has 1 new feature and 4 documentation changes. 8 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- add a Report a bug command

### Documentation

- **readme:** point bug reports at the Report a bug command
- add issue-filing instructions for AI agents
- **readme:** combine related resources and plugin comparisons
- add a Similar plugins section to the README

## 1.0.3

This release has 3 documentation changes. 5 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### Documentation

- **readme:** lead the Debugging section with `Advanced Debug Mode`, and shorten it
- **demo-vault:** add code buttons to the example-graph Try it walkthrough
- mark plugin names as code

## 1.0.2

This release has 1 documentation change. 4 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### Documentation

- refresh the developer notes on the ZIP dependency and on re-shot screenshots

## 1.0.1

This release has 3 fixes and 1 documentation change. 1 maintenance commit (tests, build, CI, refactoring, dependencies) is not listed.

### Fixed

- export on mobile. The export used to close its dialog and do nothing at all on a phone or tablet; it now opens the destination prompt and writes the bundle
- create the output folder on mobile when the vault does not have it yet, instead of silently writing nothing
- **deps:** update `devalue` to 5.9.4 (GHSA-9rgm-9g3h-6x36)

### Documentation

- add store screenshots and a README gallery

## 1.0.0

- Initial implementations
