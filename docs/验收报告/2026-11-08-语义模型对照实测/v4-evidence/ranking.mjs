// Evaluation-only retrieval functions. No model calls, database access, or production wiring.
const normal=s=>s.normalize('NFKC').toLowerCase();
const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'});
export const textOf=d=>d.title+(d.body===null?'':'\n'+d.body);
export function eligible(d,q,principal){
  return (d.owner===null||d.owner===principal)&&!d.deleted&&d.published!==false&&
    (q.version?d.version===q.version:d.current!==false);
}
export function tokenize(text){
  const value=normal(text);
  const latin=value.match(/[a-z][a-z0-9_]*(?:\+\+|#)?|\d+(?:\.\d+)?/gu)??[];
  const rest=value.replace(/[a-z][a-z0-9_]*(?:\+\+|#)?|\d+(?:\.\d+)?/gu,' ');
  return [...latin,...[...segmenter.segment(rest)].filter(s=>s.isWordLike).map(s=>s.segment)];
}
export function cosine(a,b){
  if(a.length!==1024||b.length!==1024||!a.every(Number.isFinite)||!b.every(Number.isFinite))throw Error('Invalid vector');
  let dot=0,aa=0,bb=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}
  if(aa===0||bb===0)throw Error('Zero vector');
  return Math.max(-1,Math.min(1,dot/Math.sqrt(aa*bb)));
}
export function lexical(q,docs,principal){
  const candidates=docs.filter(d=>eligible(d,q,principal));
  const terms=[...new Set(tokenize(q.text))];
  if(!terms.length)return [];
  const rows=candidates.map(d=>({d,tokens:tokenize(d.title+' '+d.title+' '+(d.body??''))}));
  const average=rows.reduce((n,r)=>n+r.tokens.length,0)/(rows.length||1);
  return rows.map(({d,tokens})=>{
    let score=0;
    for(const t of terms){
      const count=tokens.filter(x=>x===t).length;
      if(!count)continue;
      const df=rows.filter(r=>r.tokens.includes(t)).length;
      const idf=Math.log(1+(rows.length-df+0.5)/(df+0.5));
      score+=idf*count*2.2/(count+1.2*(0.25+0.75*tokens.length/(average||1)));
    }
    return {id:d.id,score,exactTitle:normal(d.title).includes(normal(q.text).trim())};
  }).filter(r=>r.score>0).sort((a,b)=>Number(b.exactTitle)-Number(a.exactTitle)||b.score-a.score||a.id.localeCompare(b.id));
}
export function dense(q,currentDocs,principal,run,originalDocs,minimum=-1){
  const originals=new Map(originalDocs.map(d=>[d.id,d]));
  const inputs=new Map(run.documents.map(d=>[d.id,d]));
  return currentDocs.filter(d=>eligible(d,q,principal)&&run.documentVectors[d.id]&&
      originals.get(d.id)?.version===d.version&&inputs.get(d.id)?.text===textOf(d))
    .map(d=>({id:d.id,score:cosine(run.queryVectors[q.id],run.documentVectors[d.id])}))
    .filter(r=>r.score>=minimum).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
}
export function fuse(lex,semantic){
  const map=new Map();
  for(const list of [lex.slice(0,20),semantic.slice(0,20)])for(const [index,row] of list.entries()){
    const item=map.get(row.id)??{id:row.id,score:0,exactTitle:false};
    item.score+=1/(60+index+1);item.exactTitle ||= row.exactTitle??false;map.set(row.id,item);
  }
  return [...map.values()].sort((a,b)=>Number(b.exactTitle)-Number(a.exactTitle)||b.score-a.score||a.id.localeCompare(b.id));
}
