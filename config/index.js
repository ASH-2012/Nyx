// Central config/env reader: loads and validates env, exports constants
import 'dotenv/config';

const requiredVars = ['SONAR_TOKEN', 'TARGET_SONAR_PROJECT_KEY', 'TARGET_REPO_PATH'];
const config = {};
for (const key of requiredVars) {
  if (!process.env[key]) {
    throw new Error(`[config] Required env var missing: ${key}`);
  }
  config[key] = process.env[key];
}
export const SONAR_TOKEN = config.SONAR_TOKEN;
export const TARGET_SONAR_PROJECT_KEY = config.TARGET_SONAR_PROJECT_KEY;
export const TARGET_REPO_PATH = config.TARGET_REPO_PATH;
// You may export others if needed
