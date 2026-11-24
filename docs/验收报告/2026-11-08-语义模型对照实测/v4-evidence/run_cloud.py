"""Real, bounded DashScope calls. Reads only the fixed synthetic fixture and private test config."""
import hashlib
import json
import math
import re
import time
from datetime import datetime,timezone
from benchmark_common import ROOT,FIXTURE_HASH,INSTRUCTION,DIMENSIONS,load_inputs,write_result
from cloud_budget import Budget
from cloud_config import read_config

def safe_failure(response):
    """Expose error classification only, never messages, request headers or credentials."""
    try:
        data=response.json()
    except ValueError:
        return {'httpStatus':response.status_code,'providerCode':None,'category':'non_json_response'}
    if not isinstance(data,dict):
        return {'httpStatus':response.status_code,'providerCode':None,'category':'unstructured_response'}
    nested=data.get('error') if isinstance(data.get('error'),dict) else {}
    code=data.get('code',nested.get('code'))
    if not isinstance(code,str) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_.-]{0,79}',code): code=None
    message=str(data.get('message',nested.get('message',''))).lower()
    patterns=[('model_access_denied',r'(access|permission).*(model)|model.*(access|permission)|模型.*(权限|未开通)'),
              ('api_key_invalid',r'api.?key.*(invalid|incorrect)|invalid.*api.?key'),
              ('account_or_balance',r'account|balance|arrear|payment|账号|余额|欠费|实名'),
              ('policy_or_firewall',r'policy|risk|forbidden|firewall|安全|风控'),
              ('model_unavailable',r'model.*(exist|found|available)|模型.*(存在|支持)')]
    category=next((name for name,pattern in patterns if re.search(pattern,message)),'unclassified')
    return {'httpStatus':response.status_code,'providerCode':code,'category':category}

def validate_vectors(data,count):
    values=data.get('output',{}).get('embeddings',[])
    if len(values)!=count: raise ValueError('Embedding count differs')
    by_index={}
    for item in values:
        index=item.get('text_index',item.get('index'))
        if (not isinstance(index,int) or isinstance(index,bool) or index in by_index
                or ('text_index' in item and 'index' in item and item['text_index']!=item['index'])):
            raise ValueError('Embedding index is invalid or ambiguous')
        by_index[index]=item.get('embedding')
    if set(by_index)!=set(range(count)): raise ValueError('Embedding indexes differ or repeat')
    result=[]
    for i in range(count):
        v=by_index[i]
        if not isinstance(v,list) or len(v)!=DIMENSIONS or not all(isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) for x in v):
            raise ValueError('Embedding dimension or value is invalid')
        norm=math.sqrt(sum(x*x for x in v))
        if norm<=0: raise ValueError('Zero-length embedding')
        result.append([x/norm for x in v])
    return result

def main():
    import httpx
    c=read_config()
    docs,queries=load_inputs()
    endpoint=c['endpoint']
    budget=Budget(ROOT/'cloud-budget.private.json',model=c['model'])
    calls=[]
    with httpx.Client(timeout=httpx.Timeout(25,connect=10),follow_redirects=False,trust_env=True) as client:
        def encode(texts,kind):
            if not 1<=len(texts)<=4: raise ValueError('Explicit batch cap exceeded')
            if any(len(t.encode('utf8'))>8192 for t in texts): raise ValueError('Explicit input cap exceeded')
            instruction=INSTRUCTION if kind=='query' else ''
            parameters={'dimension':DIMENSIONS,'text_type':kind,'output_type':'dense'}
            if instruction: parameters['instruct']=instruction
            body={'model':c['model'],'input':{'texts':texts},'parameters':parameters}
            reservation=budget.reserve(texts,instruction)
            start=time.perf_counter()
            try:
                response=client.post(endpoint,headers={'Authorization':'Bearer '+c['apiKey']},json=body)
            except httpx.HTTPError as exc:
                budget.finish(reservation,'transport_uncertain')
                raise RuntimeError('Cloud transport failure: '+type(exc).__name__) from None
            ms=(time.perf_counter()-start)*1000
            if response.status_code!=200:
                budget.finish(reservation,'http_'+str(response.status_code))
                failure=safe_failure(response)
                failure['at']=datetime.now(timezone.utc).isoformat()
                failure['reservation']=reservation
                failure['model']=c['model']
                write_result('cloud-failure-'+reservation+'.json',failure)
                print(json.dumps({'failure':failure}),flush=True)
                raise RuntimeError('Cloud request rejected, HTTP '+str(response.status_code))
            try: data=response.json()
            except ValueError:
                budget.finish(reservation,'invalid_json')
                raise RuntimeError('Cloud returned invalid JSON') from None
            usage=data.get('usage',{}).get('total_tokens')
            if not isinstance(usage,int) or isinstance(usage,bool) or usage<0:
                budget.finish(reservation,'usage_missing')
                raise RuntimeError('Provider token usage missing; stopping')
            budget.finish(reservation,'ok',usage)
            vectors=validate_vectors(data,len(texts))
            calls.append({'reservation':reservation,'kind':kind,'inputs':len(texts),'milliseconds':ms,'inputTokens':usage})
            return vectors,ms

        _,first_ms=encode([queries[0]['text']],'query')
        print(json.dumps({'phase':'first_response','model':c['model'],'milliseconds':first_ms}),flush=True)
        for _ in range(2): encode([queries[0]['text']],'query')
        document_vectors={}
        index_timings=[]
        for offset in range(0,len(docs),4):
            group=docs[offset:offset+4]
            vectors,ms=encode([d['text'] for d in group],'document')
            document_vectors.update({d['id']:v for d,v in zip(group,vectors)})
            index_timings.append(ms)
        query_vectors={}
        query_timings=[]
        max_diff=0
        for repeat in range(3):
            for index,q in enumerate(queries):
                vectors,ms=encode([q['text']],'query')
                query_timings.append({'id':q['id'],'repeat':repeat,'milliseconds':ms})
                if repeat==0: query_vectors[q['id']]=vectors[0]
                else: max_diff=max(max_diff,max(abs(a-b) for a,b in zip(query_vectors[q['id']],vectors[0])))
                if (index+1)%20==0: print(json.dumps({'phase':'queries','repeat':repeat,'completed':index+1,'budget':budget.summary()}),flush=True)
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    result=write_result(f'cloud-{c["model"]}-{stamp}.json',{'schemaVersion':1,'at':stamp,'provider':'bailian','region':'cn-beijing',
                        'model':c['model'],'credentialSource':c['credentialSource'],'fixtureHash':FIXTURE_HASH,'instruction':INSTRUCTION,'dimensions':DIMENSIONS,
                        'synthetic':True,'modelExecuted':True,'firstRequestMs':first_ms,'calls':calls,
                        'indexBatchTimingsMs':index_timings,'queryTimings':query_timings,'maxRepeatEmbeddingDifference':max_diff,
                        'budget':budget.summary(),'documents':docs,'queries':queries,
                        'documentVectors':document_vectors,'queryVectors':query_vectors})
    print(json.dumps({'result':str(result),'modelExecuted':True,'budget':budget.summary()}),flush=True)

if __name__=='__main__':
    main()
