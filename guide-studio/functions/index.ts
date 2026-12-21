import { createDatabaseClient, createSiteContext, errorResponse, BackendError } from './_qoder/backend.mjs';
import { createStorageClient } from './_qoder/storage.mjs';
import { createRepository } from './repository.mjs';
import { application } from './routes.mjs';
import { DEFAULT_INVITE_CODE } from './invite-code.mjs';

const repo = createRepository(createDatabaseClient(), BackendError);
const handle = application({
  repo,
  storage: createStorageClient(),
  BackendError,
  inviteCode: () => Deno.env.get('GUIDE_INVITE_CODE') || DEFAULT_INVITE_CODE,
});

Deno.serve(async request => {
  let context;
  try {
    context = createSiteContext(request);
    return await handle(context);
  } catch (error) {
    return errorResponse(error, context?.requestId);
  }
});
