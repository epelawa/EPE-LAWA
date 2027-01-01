import type { ExhaustiveDataCollection } from "@sentry/nextjs";

export const monitoringDataCollection: ExhaustiveDataCollection = {
 userInfo:false,cookies:false,httpHeaders:false,httpBodies:[],urlQueryParams:false,
 graphQL:{document:false,variables:false},genAI:{inputs:false,outputs:false},mcp:{inputs:false,outputs:false},
 databaseQueryData:false,queues:false,hostName:false,stackFrameVariables:false,frameContextLines:0,
};

/** Deliberately discard free-form context; errors must not export member content. */
export function privateMonitoringEvent<T extends object>(event: T): T {
  const clean = { ...event } as Record<string, unknown>;
  const allowed = new Set(['event_id','timestamp','type','level','platform','release','environment','sdk','exception','message','debug_meta']);
  for (const key of Object.keys(clean)) if (!allowed.has(key)) delete clean[key];
  if (clean.message) clean.message = 'Application error';
  if (clean.exception && typeof clean.exception === 'object') {
    const values = (clean.exception as { values?: Array<Record<string, unknown>> }).values;
    clean.exception = { values: values?.map((value) => ({
      type: typeof value.type === 'string' && /^[\w.]{1,80}$/.test(value.type) ? value.type : 'Error',
      value: 'Error details withheld for privacy',
      stacktrace: value.stacktrace && typeof value.stacktrace === 'object' ? {
        frames: ((value.stacktrace as { frames?: Array<Record<string, unknown>> }).frames ?? []).slice(-40).map((frame) => ({
          filename: typeof frame.filename === 'string' ? frame.filename.split(/[?#]/)[0].replace(/https?:\/\/[^/]+/, '') : undefined,
          lineno: frame.lineno, colno: frame.colno, in_app: frame.in_app,
        })),
      } : undefined,
    })) };
  }
  return clean as T;
}
