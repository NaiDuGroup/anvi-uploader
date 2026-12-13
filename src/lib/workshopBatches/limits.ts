/** Largest file the 6-month history takes (`POST /api/workshop-batches` refuses a bigger one). Checked before the upload. */
export const WORKSHOP_BATCH_MAX_BYTES = 80 * 1024 * 1024;
