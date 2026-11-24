"""Fixed, synthetic-only input contract for both approved benchmark providers."""
import hashlib
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent
FIXTURE_HASH='2ab6db4c9f509e9fd094694da3bccda22b827984cbfd781db50053f7995e7181'
INSTRUCTION='Given a learning-related search query, retrieve relevant learning notes, source descriptions, or learning records.'
DIMENSIONS=1024

def load_inputs():
    raw=(ROOT/'fixtures.v1.json').read_bytes()
    if hashlib.sha256(raw).hexdigest()!=FIXTURE_HASH:
        raise ValueError('Fixed synthetic fixture hash differs; refusing model input')
    fixture=json.loads(raw)
    if fixture.get('synthetic') is not True or fixture.get('principal')!='learner-a':
        raise ValueError('Synthetic fixture identity differs')
    # Include an accessible historical version only for explicitly versioned queries.
    docs=[d for d in fixture['documents'] if d['owner'] in (None,fixture['principal'])
          and not d.get('deleted',False) and d.get('published',True)]
    documents=[{'id':d['id'],'text':d['title']+('\n'+d['body'] if d['body'] is not None else ''),
                'coverage':'body' if d['body'] is not None else 'metadata_only'} for d in docs]
    queries=[{'id':q['id'],'text':q['text']} for q in fixture['queries']]
    assert len(documents)==32 and len(queries)==60
    return documents,queries

def write_result(name,payload):
    folder=ROOT/'results'
    folder.mkdir(exist_ok=True)
    path=folder/name
    with path.open('x') as out:
        json.dump(payload,out,ensure_ascii=False,allow_nan=False,separators=(',',':'))
        out.write('\n')
    return path
