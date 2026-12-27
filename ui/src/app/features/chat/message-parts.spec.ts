import { messageParts } from './message-parts';

describe('messageParts', () => {
  it('leaves an ordinary message alone', () => {
    expect(messageParts('one\n  two')).toEqual({ text: 'one\n  two', blocks: [], attachments: [] });
  });

  it('takes the attachments out of a live message', () => {
    expect(messageParts('See\n📎 a.png\n📎 plan.pdf')).toEqual({
      text: 'See',
      blocks: [],
      attachments: ['a.png', 'plan.pdf'],
    });
  });

  it('reads the saved paths of a resumed session, naming each file once', () => {
    const raw = 'See\n📎 a.png\n\nAttached files (saved on disk):\n- C:\\x\\1700-a.png\n- /tmp/1701-plan.pdf\n';
    expect(messageParts(raw)).toEqual({ text: 'See', blocks: [], attachments: ['a.png', 'plan.pdf'] });
  });

  it('drops the sentence sent with an attachment that has no text', () => {
    const raw = 'Please look at the attached image.\n\nAttached image files (saved on disk):\n- /tmp/1-a.png\n';
    expect(messageParts(raw)).toEqual({ text: '', blocks: [], attachments: ['a.png'] });
  });

  it('folds pasted text and files, also when they hold a code fence', () => {
    const raw = 'Look\n\nPasted text (2 lines):\n```\na\nb\n```\n\nFile x.md (1 lines):\n~~~~\n```\n~~~~';
    expect(messageParts(raw)).toEqual({
      text: 'Look',
      attachments: [],
      blocks: [
        { key: '#0', name: 'Pasted text', lines: 2, body: 'a\nb' },
        { key: '#1', name: 'File x.md', lines: 1, body: '```' },
      ],
    });
  });
});
