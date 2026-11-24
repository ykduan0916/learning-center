"""Record the D36 run and preservation checks without copying credentials or ledgers."""
import hashlib
import json
import subprocess
from datetime import datetime,timezone
from pathlib import Path
from cloud_config import ONTOOS_CONFIG,read_config
from cloud_budget import Budget

root=Path(__file__).resolve().parent
project=root.parent.parent
report=project/'docs/验收报告/2026-11-08-语义模型对照实测'
sha=lambda b:hashlib.sha256(b).hexdigest()
saved=json.loads((root/'config-preservation.private.json').read_text())
config_checks={'ontoosConfigUnchanged':sha(ONTOOS_CONFIG.read_bytes())==saved['ontoosConfigSha256'],
               'learningEnvUnchanged':sha((project/'.env').read_bytes())==saved['projectEnvSha256']}
assert all(config_checks.values()),'Config drift; inspect before declaring preservation'
old=json.loads((root/'archive/d35-before-v4/cloud-budget.private.json').read_text())
current=json.loads((root/'cloud-budget.private.json').read_text())
assert current['reservations'][:len(old['reservations'])]==[{**r,'model':old['model']} for r in old['reservations']]
run_path=root/'results/cloud-text-embedding-v4-20261108T034132Z.json'
run=json.loads(run_path.read_text())
assert run['model']=='text-embedding-v4' and run['modelExecuted'] is True
assert len(run['calls'])==191 and len(run['queryTimings'])==180
assert sum(c['inputTokens'] for c in run['calls'])==6823
budget=Budget(root/'cloud-budget.private.json').summary()
assert budget==run['budget'] and budget['requests']==193

code=['cloud_config.py','cloud_budget.py','run_cloud.py','test_cloud.py','configure-cloud.py',
      'compare-runs.mjs','evaluate-model.mjs','ranking.mjs','metrics.mjs','benchmark_common.py','record-v4-evidence.py']
logs=['cloud-v4-safety-01.log','cloud-v4-run-01.log','cloud-v4-evaluation-01.log','cloud-v4-config-and-budget.json']
sources=[*(root/name for name in code),*(root/'logs'/name for name in logs),root/'requirements.cloud.lock']
copies=[]
for p in sources:
    content=p.read_bytes()
    dest=report/'v4-evidence'/p.name
    dest.parent.mkdir(parents=True,exist_ok=True)
    with dest.open('xb') as f:f.write(content)
    copies.append({'source':str(p.relative_to(project)),'copy':str(dest.relative_to(report)),
                   'bytes':len(content),'sha256':sha(content)})

fingerprint=subprocess.run(['node','--input-type=module','-e',
    'import {sourceFingerprint} from "./scripts/build-stamp.mjs";console.log(await sourceFingerprint());'],
    cwd=project,check=True,capture_output=True,text=True).stdout.strip()
assert fingerprint=='976ee89dba9f54fc8a41f26ab19d663cd984ca46502e4610e912f7520de5c2d2'
key=read_config()['apiKey'].encode()
for p in report.rglob('*'):
    if p.is_file():assert key not in p.read_bytes(),'Unexpected credential in public evidence'
artifacts=[run_path,root/'fixtures.v1.json',report/'bailian-20261108T034132Z-evaluation.json',
           report/'local-v4-comparison.json',report/'v4对照验收报告.md']
record={'at':datetime.now(timezone.utc).isoformat(),'decision':'D36','actualCloudModel':run['model'],
        'fixedSyntheticComparisonComplete':True,'productionModelSelected':False,
        'configPreservation':config_checks,'oldReservationsPreserved':True,'budget':budget,
        'productionSourceFingerprint':fingerprint,'credentialInPublicEvidence':False,
        'copies':copies,'artifacts':[{'file':str(p.relative_to(project)),'sha256':sha(p.read_bytes()),'bytes':p.stat().st_size} for p in artifacts]}
with (report/'v4-evidence-manifest.json').open('x') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in record.items() if k not in {'copies','artifacts'}},ensure_ascii=False))
