"""Conservative persistent reservation: uncertain/failed calls keep their budget reservation."""
import fcntl
import json
import os
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

class Budget:
    def __init__(self,path,model='text-embedding-v4'):
        if model!='text-embedding-v4': raise ValueError('Only the D36 candidate may make new requests')
        self.path=Path(path)
        self.model=model
    @contextmanager
    def locked(self):
        self.path.parent.mkdir(parents=True,exist_ok=True)
        fd=os.open(self.path,os.O_RDWR|os.O_CREAT,0o600)
        with os.fdopen(fd,'r+') as f:
            fcntl.flock(f,fcntl.LOCK_EX)
            raw=f.read()
            state=json.loads(raw) if raw else {'schemaVersion':2,'scope':'T06-02-D34-D36','limitMicrosCny':1000000,'reservations':[]}
            if state.get('schemaVersion')==1:
                if state.get('limitMicrosCny')!=1000000 or state.get('model')!='qwen3.7-text-embedding':
                    raise ValueError('Legacy budget ledger contract changed')
                state={**state,'schemaVersion':2,'scope':'T06-02-D34-D36',
                       'reservations':[{**item,'model':'qwen3.7-text-embedding'} for item in state['reservations']]}
                del state['model']
            if (state.get('schemaVersion')!=2 or state.get('limitMicrosCny')!=1000000
                    or state.get('scope')!='T06-02-D34-D36'
                    or any(x.get('model') not in {'qwen3.7-text-embedding','text-embedding-v4'} for x in state['reservations'])):
                raise ValueError('Budget ledger contract changed')
            yield state
            f.seek(0);json.dump(state,f);f.truncate();f.flush();os.fsync(f.fileno())
    def reserve(self,texts,instruction=''):
        # UTF-8 byte count bounds common byte-tokenized input; add 1024 tokens/text
        # beyond content/instruction. At the verified 0.5 CNY / million input tokens,
        # each input token is 0.5 micro-CNY. Reservation is never refunded implicitly.
        tokens=sum(len(t.encode('utf8'))+len(instruction.encode('utf8'))+1024 for t in texts)
        amount=(tokens+1)//2
        with self.locked() as ledger:
            if any(x['state']=='usage_exceeded_reservation' for x in ledger['reservations']):
                raise ValueError('Prior usage exceeded reservation; manual review required')
            if sum(x['reservedMicrosCny'] for x in ledger['reservations'])+amount>ledger['limitMicrosCny']:
                raise ValueError('One-yuan budget exhausted; no request allowed')
            if len(ledger['reservations'])>=300: raise ValueError('Finite request cap reached')
            item={'id':str(uuid.uuid4()),'at':time.time(),'model':self.model,'reservedTokens':tokens,'reservedMicrosCny':amount,'state':'reserved'}
            ledger['reservations'].append(item)
            return item['id']
    def finish(self,identifier,status,input_tokens=None):
        with self.locked() as ledger:
            item=next(x for x in ledger['reservations'] if x['id']==identifier)
            if item['state']!='reserved': raise ValueError('Reservation already finished')
            item['state']=status
            if input_tokens is not None:
                if not isinstance(input_tokens,int) or isinstance(input_tokens,bool) or input_tokens<0: raise ValueError('Invalid provider usage')
                item['actualInputTokens']=input_tokens
                item['actualMicrosCny']=input_tokens/2
                if input_tokens>item['reservedTokens']:
                    item['state']='usage_exceeded_reservation'
                    # Persist the evidence before stopping the caller.
        if input_tokens is not None and input_tokens>item['reservedTokens']:
            raise ValueError('Provider usage exceeds reservation; stop and inspect')
    def summary(self):
        with self.locked() as ledger:
            return {'requests':len(ledger['reservations']),
                    'reservedUpperBoundCny':sum(x['reservedMicrosCny'] for x in ledger['reservations'])/1000000,
                    'reportedCostCny':sum(x.get('actualMicrosCny',0) for x in ledger['reservations'])/1000000,
                    'uncertainRequests':sum(x['state']!='ok' for x in ledger['reservations']),
                    'limitCny':1,
                    'byModel':{model:{'requests':sum(x['model']==model for x in ledger['reservations']),
                                     'inputTokens':sum(x.get('actualInputTokens',0) for x in ledger['reservations'] if x['model']==model),
                                     'reportedCostCny':sum(x.get('actualMicrosCny',0) for x in ledger['reservations'] if x['model']==model)/1000000}
                               for model in sorted({x['model'] for x in ledger['reservations']})}}
