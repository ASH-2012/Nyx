// ScoutAgent: Queries SonarQube, filters results, merges new tasks to state
import { SONAR_TOKEN, TARGET_SONAR_PROJECT_KEY } from '../config/index.js';
import { readState, writeState, newTask } from '../utils/atomicState.js';
import { log } from '../utils/logger.js';

const SONAR_URL = 'https://sonarcloud.io/api/issues/search';

export default class ScoutAgent {
  async run() {
    log('ScoutAgent started');
    const state = readState();

    const query = `${SONAR_URL}?componentKeys=${encodeURIComponent(TARGET_SONAR_PROJECT_KEY)}&resolved=false&ps=500`;
    const res = await fetch(query, {
      headers: { 'Authorization': `Basic ${Buffer.from(SONAR_TOKEN + ':').toString('base64')}` },
    });
    if (!res.ok) {
      log(`ScoutAgent SonarQube fetch error: ${res.status} ${res.statusText}`);
      throw new Error(`ScoutAgent failed to fetch SonarQube issues`);
    }
    const data = await res.json();
    const issues = (data.issues ?? []).filter(
      (iss) => iss.severity === 'MAJOR' || iss.severity === 'CRITICAL'
    ).filter(
      (iss) => iss.type === 'BUG' || iss.type === 'CODE_SMELL'
    ).filter(
      (iss) => {
        const f = iss.component || '';
        return !f.endsWith('package-lock.json') && /\.js$/.test(f);
      }
    );
    let newCount = 0;
    for (const iss of issues) {
      // merge: do not overwrite existing DONE/IN_PROGRESS/ESCALATED
      const exists = state.tasks.find(
        (t) => t.id === iss.key || (t.file === iss.component && t.line === iss.line && t.rule === iss.rule)
      );
      if (exists && exists.status !== 'PENDING') continue;

      const task = newTask({
        id: iss.key,
        sonarKey: iss.key,
        rule: iss.rule,
        severity: iss.severity,
        file: iss.component,
        line: iss.line,
        message: iss.message,
      });
      // If PENDING exists, keep; else push new
      if (!exists) {
        state.tasks.push(task);
        newCount++;
      }
    }
    writeState(state);
    log(`ScoutAgent queued ${newCount} new tasks. (${issues.length} total from SonarQube)`);
  }
}
