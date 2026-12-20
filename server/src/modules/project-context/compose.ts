import type { Container } from '../../platform/container.js';
import { GetDocument } from './application-services/get-document.js';
import { GetDocumentSet, SetDocumentSet } from './application-services/document-sets.js';
import { ListDocuments } from './application-services/list-documents.js';
import { ResolveRunDocuments } from './application-services/resolve-run-documents.js';
import { DrizzleDocumentSetStore } from './infrastructure/document-set.drizzle-store.js';
import { FsDocumentFiles } from './infrastructure/document.fs-reader.js';

/** Composition root of the project-context module: the only file that sees Container. */
export function composeProjectContext(c: Container) {
  const store = new DrizzleDocumentSetStore(c.db);
  const files = new FsDocumentFiles(c.git);
  return {
    listDocuments: new ListDocuments(store, files),
    getDocument: new GetDocument(store, files),
    getDocumentSet: new GetDocumentSet(store, files),
    setDocumentSet: new SetDocumentSet(store, files),
    resolveRunDocuments: new ResolveRunDocuments(store, files),
  };
}
