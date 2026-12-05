export { default, dynamic, fetchCache, metadata } from "../../../../../admin/app/(protected)/danger/page";

// Deleting a large bucket of files runs in one request for up to a minute.
export const maxDuration = 60;
