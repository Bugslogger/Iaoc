const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),toolchain=path.join(root,'.verification/android-toolchain');
const output=path.join(root,'.verification/artifacts');
const embedded=path.join(toolchain,'jdk');
const embeddedJava=fs.existsSync(embedded)?fs.readdirSync(embedded).map(name=>path.join(embedded,name)).find(folder=>fs.existsSync(path.join(folder,'bin',process.platform==='win32'?'java.exe':'java'))):null;
const javaHome=process.env.CALLING_JAVA_HOME||process.env.JAVA_HOME||embeddedJava;
const sdkRoot=process.env.ANDROID_SDK_ROOT||process.env.ANDROID_HOME||path.join(toolchain,'sdk');
const arch=process.env.CALLING_ANDROID_ARCH||'arm64-v8a';
if(!['arm64-v8a','x86_64','armeabi-v7a','x86'].includes(arch))throw new Error('Choose one supported Android ABI');
if(!javaHome)throw new Error('Set JAVA_HOME or CALLING_JAVA_HOME to a compatible JDK; no isolated JDK was found');
if(!fs.existsSync(path.join(sdkRoot,'platforms')))throw new Error('Install the Android SDK packages first and set ANDROID_SDK_ROOT');
fs.mkdirSync(output,{recursive:true});
const secretFolder=path.join(root,'.local-secrets');fs.mkdirSync(secretFolder,{recursive:true});
const store=path.join(secretFolder,'android-debug.keystore');
const keytool=path.join(javaHome,'bin',process.platform==='win32'?'keytool.exe':'keytool');
if(!fs.existsSync(store)){
  // Standard local Android debug identity. This key is never used for release signing.
  const generated=spawnSync(keytool,['-genkeypair','-noprompt','-keystore',store,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Calling Lab Debug,O=Calling Lab,C=IN'],{stdio:'inherit'});
  if(generated.status!==0)throw new Error('Unable to generate the local development signing key');
}
const android=path.join(root,'examples/demo-mobile/android');
const env={...process.env,JAVA_HOME:javaHome,ANDROID_HOME:sdkRoot,ANDROID_SDK_ROOT:sdkRoot,
  ANDROID_USER_HOME:process.env.ANDROID_USER_HOME||path.join(toolchain,'android-user'),
  GRADLE_USER_HOME:process.env.GRADLE_USER_HOME||path.join(toolchain,'gradle'),
  PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH};
const args=[':app:assembleDebug','--no-daemon','--max-workers=2',`-PreactNativeArchitectures=${arch}`,`-PcallingDebugStoreFile=${store}`];
const wrapper=path.join(android,process.platform==='win32'?'gradlew.bat':'gradlew');
const result=process.platform==='win32'
  ?spawnSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c',`""${wrapper}" ${args.map(argument=>'"'+argument+'"').join(' ')}"`],{cwd:android,env,stdio:'inherit',windowsVerbatimArguments:true})
  :spawnSync('sh',[wrapper,...args],{cwd:android,env,stdio:'inherit'});
if(result.status!==0){process.exitCode=result.status??1;}
else{
  const apk=path.join(android,'app/build/outputs/apk/debug/app-debug.apk');
  const target=path.join(output,`calling-demo-debug-${arch}.apk`);fs.copyFileSync(apk,target);
  const sha256=createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  fs.writeFileSync(path.join(output,'android-build.json'),JSON.stringify({builtAt:new Date().toISOString(),platform:'android',variant:'debug',architecture:arch,apk:path.basename(target),sha256,physicalDeviceTested:false},null,2)+'\n');
  console.log('Android debug APK created: '+target+' (physical-device verification still required)');
}
