// Make a local-only diagnostic copy. No upload, credentials, or change to the RC.
import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {relative,resolve,isAbsolute} from 'node:path';
import {build} from 'esbuild';
import {checkPackage} from '../qa-suite/package.mjs';
const [src,dest,host,mode='all',version='v0.10.0-rc.3']=process.argv.slice(2);
assert.ok(['v0.10.0-rc.2','v0.10.0-rc.3'].includes(version));
assert.ok(src&&dest&&['devtools','trial','remote'].includes(host)&&
  ['matrix','clocks','resume','all','pacing'].includes(mode),
  'phone-build.mjs <WeChat> <new directory> devtools|trial|remote [matrix|clocks|resume|all|pacing] [version]');
const root=resolve(src), out=resolve(dest), rel=relative(root,out);
assert.ok(!existsSync(out)&&(isAbsolute(rel)||/^\.\.([\\/]|$)/.test(rel)),'Use a new directory outside the package');
const config=JSON.parse(readFileSync(resolve(root,'project.config.json'),'utf8'));
assert.equal(config.appid,'touristappid','Use the sanitized test package');
assert.equal(JSON.parse(readFileSync(resolve(root,'game.json'),'utf8')).subpackages.length,13);
const boot=readFileSync(resolve(root,'game.js'),'utf8');
assert.ok(!existsSync(resolve(root,'mut260.js')),'Already instrumented');
const engine=readFileSync(resolve(root,'cocos-js/cc.js'),'utf8');
assert.equal(engine.includes('_yjPaired'),version==='v0.10.0-rc.3',
  'Build label does not match the release pacer');
const marker='return application.init(cc);';
assert.equal(boot.split(marker).length,2);
const {outputFiles}=await build({
  entryPoints:[resolve(import.meta.dirname,'phone.mjs')],platform:'neutral',format:'cjs',
  target:'es2019',minify:true,bundle:true,write:false,define:{BUILD_LABEL:JSON.stringify(version)}
});
mkdirSync(out,{recursive:true});
cpSync(root,out,{recursive:true});
writeFileSync(resolve(out,'mut260.js'),outputFiles[0].contents);
const launch="require('./mut260').run(cc,'"+host+"','"+mode+"');";
writeFileSync(resolve(out,'game.js'),boot.replace(marker,launch+'\n        '+marker));
config.projectname='Yanjin-MUT-260-'+host+'-'+mode;
writeFileSync(resolve(out,'project.config.json'),JSON.stringify(config,null,2)+'\n');
const audit=checkPackage(out);
assert.deepEqual(audit.errors,[]);
assert.ok(audit.bytes.main<=3_000_000&&audit.total<=27_000_000);
console.log(config.projectname,version,audit.bytes.main,audit.total,'Ready. Configure the authorized test AppID in this copy only.');
