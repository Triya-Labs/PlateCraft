/** The part of an address that opens a job, encoded the way the app does. */
export const encodeJob = (params) => Buffer.from(JSON.stringify(params), 'utf8').toString('base64');
