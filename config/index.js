// Central config/env reader
require('dotenv').config();
module.exports = {
  SONAR_TOKEN: process.env.SONAR_TOKEN,
  TARGET_SONAR_PROJECT_KEY: process.env.TARGET_SONAR_PROJECT_KEY,
  TARGET_REPO_PATH: process.env.TARGET_REPO_PATH
};
