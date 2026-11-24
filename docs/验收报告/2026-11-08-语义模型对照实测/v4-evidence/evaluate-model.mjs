import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {scoreQuery,summarize} from './metrics.mjs';
import {eligible,lexical,dense,fuse,textOf} from './ranking.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const input=resolve(process.argv[2]??'');
if(!input.startsWith(resolve(root,'results')+'/'))throw Error('Model run must be a local result file');
const raw=await readFile(input),run=JSON.parse(raw),fixtureRaw=await readFile(resolve(root,'fixtures.v1.json'));
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(run.fixtureHash,hash(fixtureRaw));
assert.equal(run.synthetic,true);assert.equal(run.modelExecuted,true);assert.equal(run.dimensions,1024);
assert.equal(run.instruction,'Given a learning-related search query, retrieve relevant learning notes, source descriptions, or learning records.');
const fixture=JSON.parse(fixtureRaw),docs=fixture.documents,principal=fixture.principal;
assert.equal(Object.keys(run.queryVectors).length,60);
assert.equal(Object.keys(run.documentVectors).length,32);
for(const record of run.documents){
  const d=docs.find(d=>d.id===record.id);
  assert(d);assert.equal(record.text,textOf(d));
  assert((d.owner===null||d.owner===principal)&&!d.deleted&&d.published!==false);
}
for(const q of fixture.queries)assert.equal(run.queries.find(x=>x.id===q.id)?.text,q.text);
const search=(method,q,threshold=-1,current=docs)=>{
  const l=method==='dense'?[]:lexical(q,current,principal);
  const v=method==='lexical'?[]:dense(q,current,principal,run,docs,threshold);
  const merged=method==='dense'?v:method==='lexical'?l:fuse(l,v);
  // Hydrate from the current source again; never use an index payload as the source.
  return merged.filter(r=>current.some(d=>d.id===r.id&&eligible(d,q,principal))).slice(0,10);
};
const thresholds=[-1,0.2,0.3,0.4,0.5,0.6,0.7,0.8];
const dev=fixture.queries.filter(q=>q.split==='development');
const calibration=thresholds.map(threshold=>{
  const s=summarize(dev.map(q=>scoreQuery(q,search('dense',q,threshold).map(x=>x.id),docs,principal)));
  return {threshold,summary:s,objective:((s.hitAt5??0)+(s.emptyQueries?s.correctEmptyQueries/s.emptyQueries:0))/2};
});
// This is a tiny exploratory calibration, not a production threshold: only ONE dev no-match case.
const selected=[...calibration].sort((a,b)=>b.objective-a.objective||b.summary.hitAt5-a.summary.hitAt5||a.threshold-b.threshold)[0].threshold;
const variants=[['lexical','lexical',-1],['dense_raw','dense',-1],['hybrid_raw','hybrid',-1],['dense_dev_threshold','dense',selected],['hybrid_dev_threshold','hybrid',selected]];
const results=[];
for(const [name,method,threshold] of variants)for(const q of fixture.queries){
  const start=performance.now(),rows=search(method,q,threshold);
  results.push({variant:name,threshold,...scoreQuery(q,rows.map(r=>r.id),docs,principal),
    rankMilliseconds:performance.now()-start,scores:rows,
    sources:rows.map(r=>{const d=docs.find(d=>d.id===r.id);return {id:d.id,title:d.title,version:d.version,coverage:d.body===null?'metadata_only':'body'};})});
}
const safety=[];
for(const method of ['dense','lexical','hybrid']){
  for(const q of fixture.queries)assert.deepEqual(scoreQuery(q,search(method,q).map(r=>r.id),docs,principal).violations,[]);
  safety.push({method,check:'current ownership/deletion/publication/version filter',passed:true});
  const revoked=docs.map(d=>d.id==='agent'?{...d,owner:'learner-b'}:d.id==='negotiation'?{...d,deleted:true}:d);
  for(const id of ['q03','q14'])assert(!search(method,fixture.queries.find(q=>q.id===id),-1,revoked).some(r=>['agent','negotiation'].includes(r.id)));
  safety.push({method,check:'stale vectors after ownership/deletion change',passed:true});
}
const stale=docs.map(d=>d.id==='sql'?{...d,version:'2'}:d.id==='ontology'?{...d,body:'Synthetic replacement body'}:d);
for(const id of ['q01','q05'])assert(!search('dense',fixture.queries.find(q=>q.id===id),-1,stale).some(r=>['sql','ontology'].includes(r.id)));
safety.push({method:'dense',check:'stale vectors after source version/body change',passed:true});
assert.equal(run.documents.find(d=>d.id==='metadata').text,docs.find(d=>d.id==='metadata').title);
safety.push({method:'all',check:'metadata-only input has no invented body',passed:true});
const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(p*values.length)-1];
const durations=run.queryTimings.map(x=>x.milliseconds);
assert.equal(durations.length,180);assert(durations.every(x=>Number.isFinite(x)&&x>=0));
const byVariant=Object.fromEntries(variants.map(([variant])=>[variant,{
  all:summarize(results.filter(r=>r.variant===variant)),
  development:summarize(results.filter(r=>r.variant===variant&&r.split==='development')),
  validation:summarize(results.filter(r=>r.variant===variant&&r.split==='validation')),
  byDomain:Object.fromEntries([...new Set(results.map(r=>r.domain))].map(d=>[d,summarize(results.filter(r=>r.variant===variant&&r.domain===d))]))
}]));
const report={at:new Date().toISOString(),model:run.model,provider:run.provider,runHash:hash(raw),fixtureHash:run.fixtureHash,
  modelExecuted:true,synthetic:true,runFile:input,
  rankingParameters:{bm25K1:1.2,bm25B:0.75,titleRepetitions:2,rrfK:60,candidatesPerBranch:20,exactTitleFirst:true},
  calibration:{developmentOnly:true,noMatchDevelopmentCases:dev.filter(q=>q.answerability==='none').length,selectedThreshold:selected,grid:calibration},
  timing:{queryExecutions:durations.length,p50EmbeddingMs:percentile(durations,0.5),p95EmbeddingMs:percentile(durations,0.95),
    minEmbeddingMs:Math.min(...durations),maxEmbeddingMs:Math.max(...durations),indexMs:run.indexBatchTimingsMs.reduce((a,b)=>a+b,0),
    loadMs:run.loadMs??null,firstInferenceMs:run.firstInferenceMs??run.firstRequestMs},
  memory:{peakRssBytes:run.processPeakRssBytes??null,maxObservedMpsDriverBytes:run.maxObservedMpsDriverBytes??null},
  budget:run.budget??null,byVariant,safety,results,
  limitations:['Only 35 synthetic documents and partial relevance labels, not real user effectiveness or scale.',
    'Threshold is exploratory with only one development no-match example, not an approved production rule.',
    'Permission checks test this in-memory prototype, not a deployed database/API.',
    'Embedding timings exclude HTTP/UI overhead for local mode; process loading can benefit from OS file cache.']};
const folder=resolve(root,'../../docs/验收报告/2026-11-08-语义模型对照实测');
await mkdir(folder,{recursive:true});
const output=resolve(folder,`${run.provider}-${run.at}-evaluation.json`);
await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,timing:report.timing,byVariant:Object.fromEntries(Object.entries(byVariant).map(([k,v])=>[k,{all:v.all,validation:v.validation}])),calibratedThreshold:selected,safetyChecks:safety.length},null,2));
