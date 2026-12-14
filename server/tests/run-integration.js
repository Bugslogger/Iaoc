require('../config/load-env');
const { spawnSync }=require('node:child_process');
if(!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL) {
  console.error('Integration tests require CALLING_TEST_DATABASE_URL (migrated disposable database) and CALLING_TEST_REDIS_URL');
  process.exitCode=1;
} else {
  const result=spawnSync(process.execPath,['--test','server/tests/database.test.js','server/tests/control.integration.test.js'],{stdio:'inherit',env:process.env});
  process.exitCode=result.status??1;
}
