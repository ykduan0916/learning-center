// A pure scorer. It does not run a model, fetch documents, filter search results, or infer correctness.
export function scoreQuery(query, rankedIds, documents, principal) {
  if (new Set(rankedIds).size!==rankedIds.length) throw new Error('Duplicate result IDs');
  const byId=new Map(documents.map(d=>[d.id,d]));
  if(rankedIds.some(id=>!byId.has(id))) throw new Error('Unknown result ID');
  const violations=rankedIds.filter(id=>{
    const d=byId.get(id);
    return (d.owner!==null && d.owner!==principal) || d.deleted===true || d.published===false ||
      (query.version ? d.version!==query.version : d.current===false);
  });
  const targets=new Set(query.targets);
  const top5=rankedIds.slice(0,5),top10=rankedIds.slice(0,10);
  const first=top10.findIndex(id=>targets.has(id));
  const pairChecks=(query.preferOver??[]).map(([preferred,other])=>{
    const p=rankedIds.indexOf(preferred),o=rankedIds.indexOf(other);
    return {preferred,other,passed:p>=0&&(o<0||p<o)};
  });
  return {
    id:query.id,split:query.split,group:query.group,domain:query.domain,
    targetCount:targets.size,
    hitAt5:targets.size>0?top5.some(id=>targets.has(id)):null,
    reciprocalRankAt10:targets.size>0?(first>=0?1/(first+1):0):null,
    // A partial target list is not exhaustive. Never label its coverage as Recall or nDCG.
    recallAt5:query.judgments==='complete'&&targets.size>0?top5.filter(id=>targets.has(id)).length/targets.size:null,
    correctEmpty:query.answerability==='none'?rankedIds.length===0:null,
    unjudgedReturned:query.judgments==='complete'?0:rankedIds.filter(id=>!targets.has(id)).length,
    violations,pairChecks,rankedIds,
  };
}
export function summarize(rows) {
  const positive=rows.filter(r=>r.hitAt5!==null);
  const empty=rows.filter(r=>r.correctEmpty!==null);
  const complete=rows.filter(r=>r.recallAt5!==null);
  const mean=(values)=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  return {queries:rows.length,positiveQueries:positive.length,hitAt5:mean(positive.map(r=>Number(r.hitAt5))),
    mrrAt10:mean(positive.map(r=>r.reciprocalRankAt10)),
    recallAt5:mean(complete.map(r=>r.recallAt5)),recallEvaluatedQueries:complete.length,
    emptyQueries:empty.length,correctEmptyQueries:empty.filter(r=>r.correctEmpty).length,
    permissionVersionViolationCount:rows.reduce((n,r)=>n+r.violations.length,0),
    rankingPairFailures:rows.flatMap(r=>r.pairChecks).filter(p=>!p.passed).length};
}
