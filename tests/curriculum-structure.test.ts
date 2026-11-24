import test from 'node:test';
import assert from 'node:assert/strict';
import {curriculum,courseById,validateCurriculum,prerequisiteCourses,lessonPrerequisites} from '../src/lib/curriculum/catalog';
import {curriculumTracks,validateTracks,tracksInDomain} from '../src/lib/curriculum/tracks';
import {contentDomains} from '../src/lib/content-pipeline/domains';
import {entryPlan,suggestEntry} from '../src/lib/curriculum/entry';
import {emptyProfile} from '../src/lib/profile-schema';
import {selectEvidence,courseEvidence} from '../src/lib/curriculum/evidence';
import {contextSourceState} from '../src/lib/content-pipeline/provenance';
import {registeredSources,definitionHash} from '../src/lib/content-pipeline/registry';
import {validateGeneration,digest,type SourceDocument} from '../src/lib/content-pipeline/schema';
import {visibleGraphNodes} from '../src/lib/star-map/semantic-view';
import {initialGraphView} from '../src/lib/star-map/view-state';
import {graphNodeHref,type KnowledgeGraph} from '../src/lib/star-map/model';
import {syntheticDraft} from './fixtures/content-pipeline';
const doc=(sourceId:string,text:string,bodyHash=digest(text)):SourceDocument=>({sourceId,url:registeredSources.find(s=>s.id===sourceId)!.url,title:sourceId,bodyHash,fetchedAt:'2026-11-10T00:00:00Z',parserVersion:'synthetic',availability:'body',warnings:[],blocks:[{id:'b-same-local-id',kind:'paragraph',text,locator:'结构块1'}]});
test('17领域的基础与进阶保持独立；本体先由对象与记录进入，量化和投资独立',()=>{
 const stats = validateCurriculum();
 assert.equal(stats.domains, contentDomains.length);
 assert.equal(stats.courses, curriculum.courses.length);
 assert.equal(stats.modules, curriculum.courses.reduce((n,c)=>n+c.modules.length,0));
 assert.equal(stats.lessons, curriculum.courses.reduce((n,c)=>n+c.lessons.length,0));
 assert.ok(
   contentDomains.every(d=>curriculum.courses.filter(c=>c.domainId===d.id).length>=6),
   '每个领域均具备多门递进课程矩阵，不再停留在2门课',
 );
 const ontology=courseById('ontology-engineering')!;assert.deepEqual(ontology.prerequisiteCourseIds,['knowledge-modeling']);
 assert.equal(courseById('knowledge-modeling')!.lessons[0].title,'记录、对象与稳定标识');
 assert.notEqual(ontology.domainId,courseById('ai-foundations')!.domainId);
 assert.notEqual(courseById('quant-foundations')!.domainId,courseById('financial-reading')!.domainId);
});
test('全领域各方向均有真实课程且动态派生计数，不再硬编码固定数量上限',()=>{
 const tracks=tracksInDomain('software-databases');
 assert.equal(tracks.length,8);assert.ok(tracks.every(t=>t.courseIds.length));
 assert.deepEqual(tracks.find(t=>t.id==='frontend')!.courseIds,['web-foundations','frontend-applications']);
 assert.ok(tracks.find(t=>t.id==='backend')!.courseIds.includes('backend-services'));
 const trackStats = validateTracks();
 assert.equal(trackStats.tracks, curriculumTracks.length);
 assert.equal(trackStats.withCourses, curriculumTracks.filter(t=>t.courseIds.length>0).length);
 assert.equal(trackStats.withCourses, trackStats.tracks);
 assert.ok(tracksInDomain('quantitative').find(t=>t.id==='market-microstructure')!.courseIds.length>=1);
 assert.ok(new Set(curriculum.courses.map(c=>c.lessons.length)).size>=3);
 const c=courseById('web-foundations')!;
 assert.equal(c.modules[0].lessonIds.length,2);assert.equal(c.modules.flatMap(m=>m.lessonIds).length,5);
});
test('多层先修按拓扑顺序展开且去重，独立单元不被强制相连',()=>{
 const c=courseById('frontend-applications')!;
 assert.deepEqual(prerequisiteCourses(c).map(p=>p.id),['programming-core','web-foundations']);
 const plan=entryPlan(c,{level:'foundation',answers:{}},{});
 assert.equal(plan.included.length,14);assert.equal(new Set(plan.included).size,14);
 const shared=prerequisiteCourses(courseById('software-architecture')!);
 assert.equal(shared.filter(p=>p.id==='programming-core').length,1);
 const systems=courseById('computer-systems')!;
 assert.deepEqual(systems.prerequisiteCourseIds,['programming-core']);
 assert.equal(entryPlan(systems,{level:'foundation',answers:{}},{}).included.length,9);
 assert.deepEqual(lessonPrerequisites(systems,systems.lessons[1].id),[]);
 assert.deepEqual(lessonPrerequisites(systems,systems.lessons[3].id).map(l=>l.id),[systems.lessons[0].id,systems.lessons[1].id]);
});
test('同一人不同主题使用不同起点，职位年限不造成跳课；正确短题只暂时跳过',()=>{
 const course=courseById('ontology-engineering')!,profile={...emptyProfile,background:'资深经理',workExperience:'10+' as const,goal:{...emptyProfile.goal,topic:'量化验证',familiarity:'deeper' as const}};
 assert.equal(suggestEntry(course,profile),'foundation');assert.equal(suggestEntry(courseById('quant-validation')!,profile),'advanced');
 const first=entryPlan(course,{level:'advanced',answers:{}},{});assert.equal(first.included.length,6);assert.equal(first.needsReview.length,5);
 const id=courseById('knowledge-modeling')!.lessons[0].id;
 const checked=entryPlan(course,{level:'advanced',answers:{[id]:1}},{[id]:{correctIndex:1}});assert.deepEqual(checked.skipped,[id]);assert.equal(checked.included.length,5);
 assert.equal(entryPlan(course,{level:'foundation',answers:{[id]:1}},{[id]:{correctIndex:1}}).skipped.length,0);
 assert.equal('mastered' in checked,false);
});
test('取材按目标找到文档末部，保留完整邻段；大结构块不再因均分预算全丢失',()=>{
 const id=registeredSources[0].id,d=doc(id,'x'.repeat(12090));
 assert.equal(selectEvidence(d,['capability'],15000)[0].text.length,12090);
 const long={...d,blocks:Array.from({length:40},(_,i)=>({id:`b-${i}`,kind:'paragraph' as const,text:i===35?'target capability formula':`unrelated ${i}`,locator:`第${i}段`}))};
 const selected=selectEvidence(long,['capability'],100);assert.ok(selected.some(b=>b.id==='b-35'));assert.ok(selected.some(b=>b.id==='b-34'));assert.ok(selected.some(b=>b.id==='b-36'));
});
test('跨来源相同局部块ID被隔离；副来源改变同样使课程草稿失效',()=>{
 const course=courseById('sql-foundations')!,a=course.lessons[0].sourceIds[0],b=course.lessons[0].sourceIds[1];
 const docs=[doc(a,'完整教学正文。'.repeat(100)),doc(b,'另一个来源依据。'.repeat(100))];
 const context=courseEvidence(course,course.lessons[0].id,docs);assert.equal(context.sources?.length,2);assert.equal(new Set(context.blocks.map(x=>x.id)).size,2);
 const states=docs.map(d=>({source_id:d.sourceId,status:'ready',snapshot_id:'snapshot',body_hash:d.bodyHash,url:d.url,definition_hash:definitionHash(registeredSources.find(s=>s.id===d.sourceId)!)}));
 assert.equal(contextSourceState(context,states).changed,false);states[1].body_hash=digest('new');assert.equal(contextSourceState(context,states).changed,true);
 states[1].body_hash=docs[1].bodyHash;states[1].url='https://example.test/changed';assert.equal(contextSourceState(context,states).changed,true);
});
test('星图缩放按课程、模块、概念逐层展示，概念定位回到本站对应章节',()=>{
 const common={domainId:'domain:ontology',title:'测试',summary:'',revision:1,noteLength:0,sourceCount:1,courseId:'knowledge-modeling'};
 const graph:KnowledgeGraph={domains:[{id:'domain:ontology',title:'本体',color:'#aaa'}],nodes:[{...common,id:'course:knowledge-modeling',kind:'course'},{...common,id:'lesson:test',kind:'lesson',publicLesson:{id:'test',version:'1'}},{...common,id:'concept:test:abc',kind:'concept',publicLesson:{id:'test',version:'1'},anchor:'chapter-1'}],relations:[]};
 assert.equal(visibleGraphNodes(graph,initialGraphView,1).length,1);assert.equal(visibleGraphNodes(graph,initialGraphView,1.8).length,2);assert.equal(visibleGraphNodes(graph,initialGraphView,2.5).length,3);
 assert.match(graphNodeHref(graph.nodes[2]),/\/learn\/topics\/test\?from=star-map.*#chapter-1$/);
 assert.equal(visibleGraphNodes(graph,{...initialGraphView,course:'other'},3).length,0);
});

test('多来源预算保留靠后来源，避免第一个文档耗尽整个课程证据预算',()=>{
 const course=courseById('sql-foundations')!;
 const ids=Array.from(new Set(curriculum.courses.flatMap(c=>c.sourceIds))).slice(0,5);
 const synthetic={...course,lessons:[{...course.lessons[0],sourceIds:ids}]};
 const docs=ids.map(id=>({...doc(id,'body'),blocks:Array.from({length:40},(_,i)=>({id:`b-${i}`,kind:'paragraph' as const,text:`target ${i} `.padEnd(500,'x'),locator:`section-${i}`}))}));
 const context=courseEvidence(synthetic,synthetic.lessons[0].id,docs);
 assert.equal(context.sources?.length,5);assert.ok(context.blocks.reduce((n,b)=>n+b.text.length,0)<=36000);
});

test('自动修订拒绝偷偷更换课程目标，发布与生成共用目标约束',()=>{
 const course=courseById('sql-foundations')!;
 const context=courseEvidence(course,course.lessons[0].id,course.lessons[0].sourceIds.map(id=>doc(id,'完整教学正文。'.repeat(100))));
 const draft=syntheticDraft(context);draft.goals=context.assignment!.expectedGoals!;draft.domainIds=context.suggestedDomains;draft.entryCheck={question:'合成题',options:['A','B','C'],correctIndex:0,explanation:'合成解释'};
 assert.doesNotThrow(()=>validateGeneration({drafts:[draft]},context));draft.goals=['另一个目标','另一个目标二'];
 assert.throws(()=>validateGeneration({drafts:[draft]},context),/COURSE_GOAL_MISMATCH/);
});


test('星图方向筛选只显示该方向的课程及层级，其他方向不混入',()=>{
 const common={domainId:'domain:software-databases',title:'合成',summary:'',revision:1,noteLength:0,sourceCount:1};
 const graph:KnowledgeGraph={domains:[{id:common.domainId,title:'软件',color:'#abc'}],nodes:[{...common,id:'course:web',kind:'course',courseId:'web',trackId:'frontend'},{...common,id:'lesson:web',kind:'lesson',courseId:'web',trackId:'frontend'},{...common,id:'course:backend',kind:'course',courseId:'backend',trackId:'backend'}],relations:[]};
 assert.deepEqual(visibleGraphNodes(graph,{...initialGraphView,domain:common.domainId,track:'frontend',detail:'course'},3).map(n=>n.id),['course:web']);
 assert.deepEqual(visibleGraphNodes(graph,{...initialGraphView,track:'frontend',detail:'lesson'},1).map(n=>n.id),['course:web','lesson:web']);
});
