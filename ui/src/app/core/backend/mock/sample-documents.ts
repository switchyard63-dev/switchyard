import { CommentDto } from '../../models/changes';
import { AgentDocDto, AttachmentDto } from '../../models/documents';
import { FileProgressDto } from '../../models/task';

export const SAMPLE_IMAGE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='800' height='500'><rect width='800' height='500' fill='%234a6cf7'/><circle cx='400' cy='250' r='120' fill='white'/></svg>";

export function sampleAgentDocs(): AgentDocDto[] {
  return [
    {
      source: 'agent',
      repoId: 'r1',
      repoName: 'web-ui',
      file: 'docs/PLAN.md',
      name: 'PLAN.md',
      path: 'docs/PLAN.md',
      size: 5120,
      createdAt: Date.now() - 120000,
      kind: 'text',
    },
    {
      source: 'agent',
      repoId: 'r2',
      repoName: 'orders-api',
      file: 'NOTES.md',
      name: 'NOTES.md',
      path: 'NOTES.md',
      size: 1840,
      createdAt: Date.now() - 7200000,
      kind: 'text',
    },
  ];
}

export function sampleAttachments(): AttachmentDto[] {
  return [
    {
      file: '1797746087260-Policy_L05.pdf',
      name: 'Policy_L05.pdf',
      path: 'C:\\Users\\you\\.switchyard\\attachments\\t1\\1797746087260-Policy_L05.pdf',
      size: 482113,
      createdAt: Date.now() - 600000,
      kind: 'pdf',
    },
    {
      file: '1797746012524-image.png',
      name: 'image.png',
      path: 'C:\\x\\image.png',
      size: 90311,
      createdAt: Date.now() - 3600000,
      kind: 'image',
    },
    {
      file: '1797745433390-notes.md',
      name: 'notes.md',
      path: 'C:\\x\\notes.md',
      size: 2210,
      createdAt: Date.now() - 86400000,
      kind: 'text',
    },
  ];
}

export function sampleComments(taskId: string): CommentDto[] {
  return [
    {
      id: 'c1',
      taskId,
      repoId: 'r1',
      filePath: 'src/app.ts',
      line: 9,
      text: 'Missing null check',
      sent: false,
    },
  ];
}

/** The ticket files of the Done task. */
export function sampleFileProgress(): FileProgressDto {
  return {
    repoId: 'r1',
    source: '.scratch/footer',
    kind: 'tickets',
    steps: [
      { content: 'Fix the footer links', status: 'completed', path: '.scratch/footer/1-links.md', line: 1 },
      {
        content: 'Centre the copyright line',
        status: 'in_progress',
        path: '.scratch/footer/2-centre.md',
        line: 1,
      },
      { content: 'Add the cookie notice', status: 'pending', path: '.scratch/footer/10-cookies.md', line: 1 },
    ],
  };
}
