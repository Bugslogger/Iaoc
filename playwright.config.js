const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({
  testDir:'./tests/e2e',testMatch:'*.spec.js',workers:1,fullyParallel:false,timeout:60000,expect:{timeout:15000},
  outputDir:'.verification/browser-results',reporter:[['list'],['json',{outputFile:'.verification/c2-browser-results.json'}]],
  globalTeardown:'./tests/e2e/cleanup.js',
  use:{baseURL:'http://127.0.0.1:5174',headless:true,permissions:['camera','microphone'],
    launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']},
    screenshot:'only-on-failure',trace:'off'},
  webServer:{command:'node tests/e2e/fixture.js',url:'http://127.0.0.1:5174',timeout:90000,reuseExistingServer:false}
});
