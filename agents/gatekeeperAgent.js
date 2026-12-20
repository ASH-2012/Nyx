// GatekeeperAgent: Verifies and escalates after fixer runs
import { execSync } from 'child_process';
import { readState, writeState, TASK_STATUS } from '../utils/atomicState.js';
import { log } from '../utils/logger.js';
import { TARGET_REPO_PATH } from '../config/index.js';

export default class GatekeeperAgent {
  async run() {
    log('GatekeeperAgent started');
    const state = readState();
    const task = state.tasks.find(t => t.status === TASK_STATUS.IN_PROGRESS);
    if (!task) { log('No IN_PROGRESS task for GatekeeperAgent'); return; }
    let error = null;
    let baseBranch = '';
    try {
      // Detect HEAD
      const branchBuf = execSync('git symbolic-ref --short HEAD || echo main', {
        cwd: TARGET_REPO_PATH });
      baseBranch = branchBuf.toString().trim() || 'main';

      // Run test
      const npmResult = execSync('npm test', { cwd: TARGET_REPO_PATH, stdio: 'pipe', timeout: 180000 });
      log(`[GATEKEEPER] Test output:\n${npmResult.toString()}`);
      // If no exception: tests passed.
      task.status = TASK_STATUS.DONE;
      writeState(state);
      execSync(`git checkout ${baseBranch}`, { cwd: TARGET_REPO_PATH });
      log(`[GATEKEEPER] PASSED task ${task.id}`);
      return;
    } catch (err) {
      error = String(err.stderr ? err.stderr.toString() : err.message);
      if (!task.retries) task.retries = 0;
      task.retries++;
    }
    // Test failed / fixer errored:
    if (task.retries >= 2) {
      try {
        execSync('git reset --hard', { cwd: TARGET_REPO_PATH });
        execSync('git checkout ' + baseBranch, { cwd: TARGET_REPO_PATH });
        try { execSync("git checkout master || git checkout main", { cwd: TARGET_REPO_PATH, stdio: "ignore" }); } catch {}
      execSync(`git branch -D ${task.branch}`, { cwd: TARGET_REPO_PATH });
      } catch {}
      task.status = TASK_STATUS.ESCALATED;
      task.error = error || 'Unknown error';
      writeState(state);
      log(`[GATEKEEPER] ESCALATED task ${task.id}: ${task.error}`);
    } else {
      execSync('git reset --hard', { cwd: TARGET_REPO_PATH });
      execSync('git checkout ' + baseBranch, { cwd: TARGET_REPO_PATH });
      task.status = TASK_STATUS.PENDING;
      writeState(state);
      log(`[GATEKEEPER] Reset ${task.id} for 2nd pass`);
    }
  }
}
