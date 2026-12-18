// Only trusted, committed .rt examples in a dedicated, bootstrapped upstream checkout.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import languages from '../../shared/language-lab.json' with {type:'json'};
const {revision}=languages.find(l=>l.id==='rattle');
const [fixture='tests/first_programs/prime_explorer/src/main.rt',mode='run',expected]=process.argv.slice(2);
function evaluate(){
  if(!/^tests\/(first_programs|programs)\/[a-zA-Z0-9_]+\/src\/main\.rt$/.test(fixture)||!['build','run','test'].includes(mode)||(mode==='test'&&!expected)) {throw new Error('Expected trusted upstream fixture, mode and test output path');}
  if(process.platform!=='linux'||process.arch!=='x64'||!(/\bavx2\b/).test(readFileSync('/proc/cpuinfo','utf8'))) {throw new Error('Requires AVX2 Linux x64');}
  if(!process.env.RATTLE_REPO) {throw new Error('Set RATTLE_REPO to a trusted, bootstrapped checkout');}
  const root=realpathSync(process.env.RATTLE_REPO);
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
  if(git('rev-parse','HEAD').trim()!==revision||git('status','--porcelain','--untracked-files=no').trim()) {throw new Error('Wrong or dirty Rattle checkout');}
  const tool=join(root,'rattle');
  if(!existsSync(join(tool,'build/rattle'))) {throw new Error('Bootstrap Rattle first');}
  const source=git('show',`${revision}:rattle/${fixture}`);
  const cwd=mkdtempSync(join(tmpdir(),'spore-rt-'));
  mkdirSync(join(cwd,'src'));
  writeFileSync(join(cwd,'src/main.rt'),source);
  writeFileSync(join(cwd,'MODULE.bazel'),`bazel_dep(name="rattle")\nlocal_path_override(module_name="rattle",path=${JSON.stringify(tool)})\n`);
  writeFileSync(join(cwd,'BUILD.bazel'),'load("@rattle//bazel:rules.bzl", "rattle_binary")\nrattle_binary(name="program",deps=["@rattle//library/std"],proved=True)\n');
  const version=join(tool,'tests/outside/.bazelversion');
  if(existsSync(version)) {copyFileSync(version,join(cwd,'.bazelversion'));}
  writeFileSync(join(cwd,'.bazelrc'),`try-import ${tool}/user.bazelrc\n`);
  execFileSync('bazel',['build',':program'],{cwd,timeout:3600000,stdio:['ignore','ignore','inherit']});
  const bin=join(cwd,'bazel-bin/program');
  const report={revision,fixture,mode,sha256:createHash('sha256').update(source).digest('hex'),bin};
  if(mode==='build') {return {...report,executed:false};}
  const stdout=execFileSync(bin,[],{cwd,timeout:15000,encoding:'utf8',env:{LANG:'C'}});
  if(expected&&stdout!==readFileSync(resolve(expected),'utf8')) {throw new Error('Wrong result');}
  return {...report,executed:true,stdout};
}
try {console.log(JSON.stringify({...evaluate(),ok:true}));} catch(e) {console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;}
