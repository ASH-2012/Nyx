// Logger: Append-only, timestamped log writer, also to stdout
import fs from 'fs';
import path from 'path';
export const LOG_PATH = path.join(process.cwd(), 'runs', 'night-shift.log');

export function log(msg, meta = {}) {
  const time = new Date().toISOString();
  let tag = '';
  if (meta.system) tag = '[SYSTEM] ';
  if (meta.recovery) tag += '[RECOVERY] ';
  const line = `[${time}] ${tag}${msg}`;
  fs.appendFileSync(LOG_PATH, line + '\n');
  console.log(line);
}

// For explicit restart, call log('RESTART DETECTED', { system: true });
// For explicit recovery, call log('Resumed after crash', { recovery: true });
