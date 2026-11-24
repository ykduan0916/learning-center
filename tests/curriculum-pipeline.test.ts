import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {Pool} from 'pg';
import {migrate} from '../scripts/migrate';import {assertTestDatabase,closeTestDatabase} from './database-cleanup';
import {registeredSources,definitionHash} from '../src/lib/content-pipeline/registry';import {parseSource,parserVersion} from '../src/lib/content-pipeline/parse';
import {sampleBody,syntheticDraft} from './fixtures/content-pipeline';import {digest,generationVersion,type GenerationContext} from '../src/lib/content-pipeline/schema';
import {curriculum} from '../src/lib/curriculum/catalog';
import {queueCourseJobs} from '../src/lib/curriculum/jobs';
const original=process.env.DATABASE_URL!,admin=new Pool({connectionString:original}),name=`learning_test_${randomUUID().replaceAll('-','')}`;
let db:Pool,store:typeof import('../src/lib/content-pipeline/store'),worker:typeof import('../src/lib/content-pipeline/worker');
const courses=curriculum.courses.filter(c=>c.id.startsWith('sql-'));
const ids=[...new Set(courses.flatMap(c=>c.sourceIds))];
const changedId='postgres-joins';
const initialCount=courses.reduce((n,c)=>n+c.lessons.length,0);
const affectedCount=courses.flatMap(c=>c.lessons).filter(l=>l.sourceIds.includes(changedId)).length;
before(async()=>{await admin.query(`CREATE DATABASE "${name}"`);const u=new URL(original);u.pathname=`/${name}`;process.env.DATABASE_URL=u.href;db=(await import('../src/lib/db')).pool;await assertTestDatabase(db,name);await migrate(db);store=await import('../src/lib/content-pipeline/store');worker=await import('../src/lib/content-pipeline/worker');await store.registerSources(db);
 for(const id of ids){const source=registeredSources.find(s=>s.id===id)!,body=sampleBody(id).replace('<main>','<main id="docContent">'),doc=parseSource(body,source),snapshotId=digest([id,source.url,parserVersion,doc.bodyHash]);await db.query('INSERT INTO content_source_snapshots(id,source_id,document,raw_body) VALUES($1,$2,$3,$4)',[snapshotId,id,doc,body]);await db.query("UPDATE content_source_state SET snapshot_id=$2,status='ready',next_check_at=now()+interval '1 day',definition_hash=$3 WHERE source_id=$1",[id,snapshotId,definitionHash(source)]);}
});
after(async()=>{await closeTestDatabase(admin,db,name);await admin.end();});
test('课程缺口任务冻结多来源；同版本排队不重复，副来源触发仍能处理',async()=>{
 assert.equal(await queueCourseJobs(db,ids),initialCount);assert.equal(await queueCourseJobs(db,ids),0);
 const contexts=(await db.query('SELECT context FROM content_generation_jobs')).rows.map(r=>r.context as GenerationContext);assert.ok(contexts.every(c=>c.sources!.length>=1&&c.assignment?.contractHash));
 const result=await worker.contentCycle(db,{sourceIds:[changedId],maxJobs:1,fetch:async()=>({status:'unchanged'}),generate:async context=>{const d=syntheticDraft(context);d.domainIds=context.suggestedDomains;d.goals=context.assignment!.expectedGoals??['检验观察口径','指出结论边界'];d.entryCheck={question:'是否可以直接比较？',options:['不能','能','总是能'],correctIndex:0,explanation:'需核对条件。'};return{drafts:[d],model:'synthetic-only',requestId:'synthetic',usage:{input:1,output:1,total:2}};}});
 assert.equal(result.generated,1);const row=(await db.query('SELECT lesson_id FROM content_teaching_drafts')).rows[0];assert.match(row.lesson_id,/^public-course-sql-/);assert.equal((await db.query('SELECT count(*)::int AS n FROM content_publications')).rows[0].n,0);
});
test('副来源内容变化会禁止审核发布，原草稿与旧版本仍可核查',async()=>{
 const row=(await db.query('SELECT id FROM content_teaching_drafts')).rows[0],draft=await store.readDraft(row.id,db);assert.equal(draft!.sourceChanged,false);
 const source=registeredSources.find(s=>s.id===changedId)!,doc=parseSource(sampleBody('副来源实际修订').replace('<main>','<main id="docContent">'),source),snapshotId=digest([source.id,source.url,parserVersion,doc.bodyHash]);await db.query('INSERT INTO content_source_snapshots(id,source_id,document,raw_body) VALUES($1,$2,$3,$4)',[snapshotId,source.id,doc,'synthetic']);await db.query('UPDATE content_source_state SET previous_snapshot_id=snapshot_id,snapshot_id=$2 WHERE source_id=$1',[source.id,snapshotId]);
 const changed=await store.readDraft(row.id,db);assert.equal(changed!.sourceChanged,true);
 await assert.rejects(()=>store.publishDraft(row.id,digest(draft!.draft),'合成审核：来源改变必须阻断发布，保留原草稿。',db),{code:'SOURCE_CHANGED'});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM content_publications')).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM content_source_snapshots')).rows[0].n,ids.length+1);
 assert.equal(await queueCourseJobs(db,[source.id]),affectedCount);assert.equal((await db.query("SELECT count(*)::int AS n FROM content_generation_jobs WHERE status='queued' AND processor_version=$1",[generationVersion])).rows[0].n,initialCount);
});

test('部分来源暂时不可用，不以残缺证据重生成替代已核对教材',async()=>{
 const before=(await db.query('SELECT count(*)::int n FROM content_generation_jobs')).rows[0].n;
 await db.query("UPDATE content_source_state SET status='failed' WHERE source_id=ANY($1)",[ids.filter(id=>id!==changedId)]);
 assert.equal(await queueCourseJobs(db,ids),0);
 assert.equal((await db.query('SELECT count(*)::int n FROM content_generation_jobs')).rows[0].n,before);
});
