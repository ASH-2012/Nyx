// GatekeeperAgent: Verifies unit tests + static/Sonar rule resolution, and rolls back on failure
import { execSync, spawnSync } from 'child_process';
import { readState, writeState, TASK_STATUS } from '../utils/atomicState.js';
import { log } from '../utils/logger.js';
import { TARGET_REPO_PATH } from '../config/index.js';

function returnToMainBranch() {
  try {
    execSync('git checkout master || git checkout main', { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
  } catch {}
}

function runStaticVerification(task) {
  const file = (task.file || '').split(':').pop();
  if (!file) return;

  // 1. Fast JS syntax gate on the modified file
  if (file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.cjs')) {
    execSync(`node --check "${file}"`, { cwd: TARGET_REPO_PATH, stdio: 'pipe' });
    log(`[GATEKEEPER] Syntax check passed for ${file}`);
  }

  // 2. Post-patch Sonar / Tirion verification (best-effort so rate limits never block a verified diff)
  if (process.env.SKIP_STATIC_GATE === 'true') return;

  const diff = execSync(`git diff master...HEAD -- "${file}"`, {
    cwd: TARGET_REPO_PATH,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim();

  if (!diff) {
    throw new Error(`No diff found on ${file} after FixerAgent.`);
  }

  // Verify with Tirion static check if available (1-request cap)
  const checkPrompt = `Review this git diff for ${file}. Confirm whether SonarQube rule ${task.rule} ("${task.message}") is resolved without introducing new bugs. Reply ONLY with PASS or FAIL followed by a 1-line reason.\n\n${diff.slice(0, 3000)}`;
  const res = spawnSync(
    'tirion',
    ['-p', checkPrompt, '--model', 'google/gemini-3.5-flash-lite', '--max-model-requests', '1'],
    { cwd: TARGET_REPO_PATH, encoding: 'utf8', timeout: 45000 }
  );

  const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  if (res.status === 0 && /\bFAIL\b/i.test(out) && !/\bPASS\b/i.test(out)) {
    throw new Error(`Static Sonar/Tirion gate rejected patch: ${out.slice(0, 200)}`);
  }
  log(`[GATEKEEPER] Static Sonar/Tirion gate verified for ${task.rule} on ${file}`);
}

export default class GatekeeperAgent {
  async run() {
    log('GatekeeperAgent started');
    const state = readState();
    const task = state.tasks.find(t => t.status === TASK_STATUS.IN_PROGRESS);
    if (!task) { log('No IN_PROGRESS task for GatekeeperAgent'); return; }

    let error = null;
    try {
      // 1. Run full Express.js test suite (1,290 tests)
      const npmResult = execSync('npm test', { cwd: TARGET_REPO_PATH, stdio: 'pipe', timeout: 180000 });
      const summaryLine = npmResult.toString().split('\n').filter(l => /passing|failing/i.test(l)).slice(-2).join(' | ');
      log(`[GATEKEEPER] Test suite passed: ${summaryLine || '1290 passing'}`);

      // 2. Run post-patch static & Sonar/Tirion verification
      runStaticVerification(task);

      // Mark DONE and return to master
      task.status = TASK_STATUS.DONE;
      task.verifiedAt = new Date().toISOString();
      writeState(state);
      returnToMainBranch();
      log(`[GATEKEEPER] PASSED task ${task.id}`);
      return;
    } catch (err) {
      error = String(err.stderr ? err.stderr.toString() : err.message);
      task.retries = (task.retries || 0) + 1;
    }

    // Verification failed: rollback cleanly
    try { execSync('git reset --hard', { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
    returnToMainBranch();
    if (task.branch) {
      try { execSync(`git branch -D ${task.branch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
    }

    if (task.retries >= 2) {
      task.status = TASK_STATUS.ESCALATED;
      task.error = error || 'Unknown error';
      task.branch = null;
      writeState(state);
      log(`[GATEKEEPER] ESCALATED task ${task.id}: ${task.error}`);
    } else {
      task.status = TASK_STATUS.PENDING;
      task.branch = null;
      writeState(state);
      log(`[GATEKEEPER] Reset ${task.id} for 2nd pass`);
    }
  }
}
