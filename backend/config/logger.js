import { createLogger, format, transports } from 'winston';
export function errorClass(error) {
  if (!(error instanceof Error)) return 'Unknown';
  return error.constructor?.name ?? 'Unknown';
}

export function apiLogger(level, processName = 'api') {
  return createLogger({
    level,
    defaultMeta: { process: processName },
    format: format.combine(format.timestamp(), format.json()),
    transports: [new transports.Console()],
  });
}
