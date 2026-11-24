// Offline evidence comparison only. No network, model calls or application imports.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root=dirname(fileURLToPath(import.meta.url));
const folder=resolve(root,'../../docs/验收报告/2026-11-08-语义模型对照实测');
const local=JSON.parse(await readFile(resolve(folder,'local-20261108T030716Z-evaluation.json')));
const cloud=JSON.parse(await readFile(resolve(folder,'bailian-20261108T034132Z-evaluation.json')));
const fixture=JSON.parse(await readFile(resolve(root,'fixtures.v1.json')));
assert.equal(local.fixtureHash,cloud.fixtureHash);
assert.equal(local.model,'Qwen/Qwen3-Embedding-0.6B');
assert.equal(cloud.model,'text-embedding-v4');
assert.deepEqual(local.rankingParameters,cloud.rankingParameters);
assert.deepEqual(local.byVariant.lexical,cloud.byVariant.lexical);
const runs=await Promise.all([local,cloud].map(async e=>{
  const raw=await readFile(e.runFile);
  assert.equal(createHash('sha256').update(raw).digest('hex'),e.runHash);
  return JSON.parse(raw);
}));
assert.deepEqual(runs[0].documents,runs[1].documents);
assert.deepEqual(runs[0].queries,runs[1].queries);
assert.equal(runs[0].instruction,runs[1].instruction);
assert.equal(runs[0].dimensions,runs[1].dimensions);
assert.equal(runs[1].calls.length,191);
assert.equal(runs[1].calls.reduce((n,c)=>n+c.inputTokens,0),6823);
const cases=['q10','q07','q21','s01','s02','q20','q26','q30','s29'].map(id=>({
  id,text:fixture.queries.find(q=>q.id===id).text,
  models:Object.fromEntries([['local',local],['cloud',cloud]].map(([name,e])=>[name,
    Object.fromEntries(['lexical','dense_raw','hybrid_raw','dense_dev_threshold'].map(variant=>{
      const r=e.results.find(r=>r.id===id&&r.variant===variant);
      return [variant,{hitAt5:r.hitAt5,targetRank:r.reciprocalRankAt10?1/r.reciprocalRankAt10:null,
        correctEmpty:r.correctEmpty,pairChecks:r.pairChecks,topThree:r.sources.slice(0,3),
        topScore:r.scores[0]?.score??null}];
    }))]))
}));
const result={at:new Date().toISOString(),fixtureHash:local.fixtureHash,sameInputsAndRanker:true,
  productionSelection:false,privateContentIncluded:false,
  local:{model:local.model,metrics:local.byVariant,timing:local.timing,memory:local.memory},
  cloud:{model:cloud.model,metrics:cloud.byVariant,timing:cloud.timing,budget:cloud.budget},
  cases,limitations:['Partial labels and only 35 short synthetic documents; no universal quality conclusion.',
    'Local duration is embedding compute; cloud duration includes HTTP/network but neither includes product UI.',
    'No re-ranking parameters were tuned from the validation results.']};
const output=resolve(folder,'local-v4-comparison.json');
await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,sameInputsAndRanker:true,comparedCases:cases.length,
  localOverallMrr:local.byVariant.dense_raw.all.mrrAt10,cloudOverallMrr:cloud.byVariant.dense_raw.all.mrrAt10}));
