import { Handlers } from './mock-store';
import { SAMPLE_IMAGE, sampleAgentDocs, sampleAttachments } from './sample-documents';

/** Files and links. Opening one does nothing in a browser. */
export function documentHandlers(): Handlers {
  return {
    agentDocs: sampleAgentDocs,
    attachments: sampleAttachments,
    attachmentData: () => SAMPLE_IMAGE,
    openAttachment: () => null,
    attachmentOpen: () => null,
    fileOpen: () => null,
    openFile: () => null,
    openFolder: () => null,
    openLink: () => null,
  };
}
