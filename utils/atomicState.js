// Atomic state file utility using POSIX-crash-safe Node.js fs primitives
import fs from 'fs';
import path from 'path';

export const STATE_PATH = path.join(process.cwd(), 'state', 'checkpoint.json');

export const TASK_STATUS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  DONE: 'DONE',
  ESCALATED: 'ESCALATED',
};

// State shape: { tasks: Task[], lastUpdated }
export function readState() {
  try {
    const data = fs.readFileSync(STATE_PATH, 'utf8');
    const loaded = JSON.parse(data);
    if (!loaded.tasks) loaded.tasks = [];
    return loaded;
  } catch (e) {
    if (e.code === 'ENOENT') return { tasks: [], lastUpdated: null };
    throw new Error(`[atomicState] Error reading state: ${e.message}`);
  }
}

export function writeState(state) {
  state.lastUpdated = new Date().toISOString();
  const tmpPath = STATE_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2));
  const fd = fs.openSync(tmpPath, 'r');
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.renameSync(tmpPath, STATE_PATH);
}

// Task schema for validation/users:
// { id, sonarKey, rule, severity, file, line, message, status, retries, branch, error, updatedAt }
export function newTask(input) {
  return {
    ...input,
    status: TASK_STATUS.PENDING,
    retries: 0,
    branch: null,
    error: null,
    updatedAt: new Date().toISOString(),
  };
}
