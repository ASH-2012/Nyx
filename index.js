import ScoutAgent from './agents/scoutAgent.js';
import FixerAgent from './agents/fixerAgent.js';
import GatekeeperAgent from './agents/gatekeeperAgent.js';
import { readState, writeState, TASK_STATUS } from './utils/atomicState.js';
import { log } from './utils/logger.js';
import { TARGET_REPO_PATH } from './config/index.js';
import generateReport from './utils/reportGenerator.js';
import { execSync } from 'child_process';

function cleanTargetRepo(branchName) {
  try { execSync('git reset --hard', { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  try { execSync('git clean -fd', { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  try {
    execSync('git checkout master || git checkout main', { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
  } catch {}
  if (branchName) {
    try { execSync(`git branch -D ${branchName}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  }
}

function recoverDirtyTasks() {
  const state = readState();
  const dirtyTasks = state.tasks.filter(t => t.status === TASK_STATUS.IN_PROGRESS);
  if (dirtyTasks.length === 0) return;

  log('[SYSTEM] RESTART DETECTED', { system: true });
  for (const task of dirtyTasks) {
    log(`[RECOVERY] Resetting dirty repo and resuming task ${task.id}`, { recovery: true });
    cleanTargetRepo(`nyx/fix-${task.id}`);
    task.status = TASK_STATUS.PENDING;
    task.branch = null;
    task.updatedAt = new Date().toISOString();
  }
  writeState(state);
}

async function main() {
  let maxTasks = null;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--max-tasks=')) {
      maxTasks = parseInt(arg.split('=')[1], 10);
    }
  }

  recoverDirtyTasks();
  await new ScoutAgent().run();

  let processed = 0;
  while (true) {
    if (maxTasks && processed >= maxTasks) break;
    const state = readState();
    const task = state.tasks.find(t => t.status === TASK_STATUS.PENDING);
    if (!task) break;

    processed++;
    try {
      await new FixerAgent().run();
      await new GatekeeperAgent().run();
    } catch (e) {
      log(`Error in main loop for task ${task.id}: ${e.message}`);
      cleanTargetRepo(`nyx/fix-${task.id}`);
      const freshState = readState();
      const failedTask = freshState.tasks.find(t => t.id === task.id);
      if (failedTask) {
        failedTask.retries = (failedTask.retries || 0) + 1;
        failedTask.error = e.message;
        failedTask.branch = null;
        failedTask.status = failedTask.retries >= 2 ? TASK_STATUS.ESCALATED : TASK_STATUS.PENDING;
        failedTask.updatedAt = new Date().toISOString();
        writeState(freshState);
      }
    }
  }

  generateReport();
  log('Night shift complete.');
}

main().catch(e => {
  log(`Fatal error: ${e.message}`);
});
