import {
  describe,
  expect,
  it
} from 'vitest';

import type { NoteTitleCandidates } from './note-title.ts';

import { NoteTitleSource } from '../plugin-settings.ts';
import {
  chooseNoteTitle,
  formatNoteTitleDisagreements,
  hasLeadingLevel1Heading,
  hasNoteTitleDisagreement
} from './note-title.ts';

function candidates(fileName: string, titleProperty: null | string, leadingHeading: null | string): NoteTitleCandidates {
  return { fileName, leadingHeading, titleProperty };
}

describe('chooseNoteTitle', () => {
  it('should show a note whose title, heading and file name agree with its own heading only', () => {
    expect(chooseNoteTitle(candidates('Board', 'Board', 'Board'), NoteTitleSource.HeadingTitleFileName)).toEqual({
      shouldAddHeading: false,
      shouldMarkLeadingHeading: true,
      title: 'Board'
    });
  });

  it('should treat a heading that differs only by case, spacing or forbidden characters as the title', () => {
    expect(chooseNoteTitle(candidates('Q1 Plan draft', null, 'q1  plan: draft'), NoteTitleSource.FileName)).toMatchObject({
      shouldAddHeading: false,
      shouldMarkLeadingHeading: true,
      title: 'Q1 Plan draft'
    });
  });

  it('should add the file name above a note with no heading and no title property', () => {
    expect(chooseNoteTitle(candidates('Plain', null, null), NoteTitleSource.HeadingTitleFileName)).toEqual({
      shouldAddHeading: true,
      shouldMarkLeadingHeading: false,
      title: 'Plain'
    });
  });

  it('should keep a differing heading as content when the file name is the title', () => {
    expect(chooseNoteTitle(candidates('Board', null, 'Overview'), NoteTitleSource.FileName)).toEqual({
      shouldAddHeading: true,
      shouldMarkLeadingHeading: false,
      title: 'Board'
    });
  });

  it.each([
    [NoteTitleSource.HeadingTitleFileName, 'Heading'],
    [NoteTitleSource.TitleHeadingFileName, 'Title'],
    [NoteTitleSource.HeadingFileName, 'Heading'],
    [NoteTitleSource.TitleFileName, 'Title'],
    [NoteTitleSource.FileName, 'File']
  ])('should pick by the %s order', (source, expected) => {
    expect(chooseNoteTitle(candidates('File', 'Title', 'Heading'), source).title).toBe(expected);
  });

  it.each([
    [NoteTitleSource.HeadingTitleFileName, 'Title'],
    [NoteTitleSource.TitleHeadingFileName, 'Title'],
    [NoteTitleSource.HeadingFileName, 'File'],
    [NoteTitleSource.TitleFileName, 'Title']
  ])('should fall through a missing heading under the %s order', (source, expected) => {
    expect(chooseNoteTitle(candidates('File', 'Title', null), source)).toEqual({
      shouldAddHeading: true,
      shouldMarkLeadingHeading: false,
      title: expected
    });
  });

  it('should fall through a blank title property', () => {
    expect(chooseNoteTitle(candidates('File', '  ', null), NoteTitleSource.TitleFileName).title).toBe('File');
  });

  it('should add nothing under No added title, but still choose a title for a table of contents', () => {
    expect(chooseNoteTitle(candidates('File', 'Title', null), NoteTitleSource.None)).toEqual({
      shouldAddHeading: false,
      shouldMarkLeadingHeading: false,
      title: 'Title'
    });
  });
});

describe('hasNoteTitleDisagreement', () => {
  it.each([
    ['all three agree', candidates('Board', 'Board', 'Board'), false],
    ['only the file name exists', candidates('Board', null, null), false],
    ['a forbidden character differs', candidates('A B', 'A: B', 'a/b'), false],
    ['the heading differs from the title', candidates('Board', 'Board', 'Overview'), true],
    ['the heading differs from the file name', candidates('Board', null, 'Overview'), true],
    ['the title differs from the file name', candidates('Board', 'Overview', null), true],
    ['all three differ', candidates('One', 'Two', 'Three'), true]
  ])('should say whether they disagree when %s', (_name, value, expected) => {
    expect(hasNoteTitleDisagreement(value)).toBe(expected);
  });
});

describe('formatNoteTitleDisagreements', () => {
  it('should say nothing when nothing disagrees', () => {
    expect(formatNoteTitleDisagreements([])).toBe('');
  });

  it('should name one note with the values it has', () => {
    expect(formatNoteTitleDisagreements([{ ...candidates('A', 'B', null), path: 'x/A.md' }])).toBe(
      'Titles disagree in 1 note: x/A.md (file name "A", title "B").'
    );
  });

  it('should name the first three notes and count the rest', () => {
    const disagreements = ['1', '2', '3', '4', '5'].map((name) => ({ ...candidates(name, name, 'H'), path: `${name}.md` }));
    expect(formatNoteTitleDisagreements(disagreements)).toBe(
      'Titles disagree in 5 notes: 1.md (file name "1", title "1", heading "H"); 2.md (file name "2", title "2", heading "H"); '
        + '3.md (file name "3", title "3", heading "H"), and 2 more (see the console).'
    );
  });
});

describe('hasLeadingLevel1Heading', () => {
  it.each([
    ['# Title\nBody', true],
    ['\n\n# Title', true],
    ['   # Title', true],
    ['#', true],
    ['Title\n===', true],
    ['Title\n=====  \nBody', true],
    ['Title\r\n===\r\nBody', true],
    ['\r\n#\r\nBody', true],
    ['', false],
    ['\n  \n', false],
    ['## Title', false],
    ['#Title', false],
    ['    # Code', false],
    ['Body\n# Title', false],
    ['    Code\n===', false],
    ['\tCode\n===', false],
    ['Title\n---', false]
  ])('should read %j as opening with a level-1 heading: %s', (body, expected) => {
    expect(hasLeadingLevel1Heading(body)).toBe(expected);
  });
});
