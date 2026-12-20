// Generate morning-report.md from state and log
import fs from 'fs';
import path from 'path';

export default function generateReport() {
  const statePath = path.join(process.cwd(), 'state', 'checkpoint.json');
  const logPath = path.join(process.cwd(), 'runs', 'night-shift.log');
  const reportPath = path.join(process.cwd(), 'runs', 'morning-report.md');
  let state = { tasks: [] }, logLines = [];
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch {}
  try { logLines = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/); } catch {}

  const fixed = state.tasks.filter(t => t.status === 'DONE').map(t => `- ${t.id} (${t.branch || ''})`);
  const escalated = state.tasks.filter(t => t.status === 'ESCALATED').map(t => `- ${t.id}: ${t.error || ''}`);
  const events = logLines.filter(l => l.includes('[SYSTEM] RESTART DETECTED') || l.includes('[RECOVERY]'));

  const out = [
    '# Morning Report',
    '',
    `## Fixed Tasks (${fixed.length})`,
    ...(fixed.length ? fixed : ['- None']),
    '',
    `## Escalated/Refused Tasks (${escalated.length})`,
    ...(escalated.length ? escalated : ['- None']),
    '',
    '## Crash/Recovery Events',
    ...(events.length ? events : ['- None']),
    ''
  ].join('\n');

  fs.writeFileSync(reportPath, out);
  return out;
}
