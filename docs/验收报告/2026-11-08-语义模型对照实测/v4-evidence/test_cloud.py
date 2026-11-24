import tempfile
import unittest
import json
from unittest.mock import patch
from pathlib import Path
from cloud_budget import Budget
from run_cloud import validate_vectors,safe_failure
from benchmark_common import load_inputs,DIMENSIONS
from cloud_config import ontoos_values,read_config,BEIJING_NATIVE_ENDPOINT,CURRENT_MODEL

class SafetyTests(unittest.TestCase):
    def test_fixed_input_excludes_other_owner_deleted_unpublished(self):
        docs,queries=load_inputs()
        self.assertEqual(len(docs),32)
        self.assertEqual(len(queries),60)
        self.assertFalse({'other-private','deleted','unpublished'}&{d['id'] for d in docs})
        self.assertEqual(next(d for d in docs if d['id']=='metadata')['coverage'],'metadata_only')

    def test_budget_persists_and_charges_uncertain_calls_conservatively(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as folder:
            path=Path(folder)/'ledger.json'
            b=Budget(path)
            first=b.reserve(['合成材料'])
            b.finish(first,'transport_uncertain')
            second=Budget(path).reserve(['query'])
            b.finish(second,'ok',3)
            s=b.summary()
            self.assertEqual(s['requests'],2)
            self.assertEqual(s['uncertainRequests'],1)
            self.assertGreater(s['reservedUpperBoundCny'],s['reportedCostCny'])
            self.assertEqual(path.stat().st_mode&0o777,0o600)

    def test_budget_rejects_before_request_and_retains_overreported_usage(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as folder:
            b=Budget(Path(folder)/'ledger.json')
            with self.assertRaisesRegex(ValueError,'budget exhausted'): b.reserve(['a'*2000000])
            self.assertEqual(b.summary()['requests'],0)
            ident=b.reserve(['a'])
            with self.assertRaisesRegex(ValueError,'exceeds reservation'): b.finish(ident,'ok',9999)
            self.assertEqual(b.summary()['uncertainRequests'],1)
            with self.assertRaisesRegex(ValueError,'already finished'): b.finish(ident,'ok',1)
            with self.assertRaisesRegex(ValueError,'manual review required'): b.reserve(['another'])

    def test_vectors_validate_order_dimension_and_finiteness(self):
        v=[1.0]+[0.0]*(DIMENSIONS-1)
        good={'output':{'embeddings':[{'text_index':1,'embedding':v},{'text_index':0,'embedding':v}]}}
        self.assertEqual(len(validate_vectors(good,2)),2)
        for bad in [[],[float('nan')]*DIMENSIONS,[0.0]*DIMENSIONS]:
            with self.assertRaises(ValueError): validate_vectors({'output':{'embeddings':[{'text_index':0,'embedding':bad}]}},1)
        with self.assertRaises(ValueError): validate_vectors(good,1)
        self.assertEqual(validate_vectors({'output':{'embeddings':[{'index':0,'embedding':v}]}},1),[v])
        for idx in [True,-1,1.0]:
            with self.assertRaises(ValueError): validate_vectors({'output':{'embeddings':[{'index':idx,'embedding':v}]}},1)
        with self.assertRaises(ValueError): validate_vectors({'output':{'embeddings':[{'index':0,'text_index':1,'embedding':v}]}},1)

    def test_ontoos_reader_limits_provider_and_does_not_evaluate_shell(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as folder:
            p=Path(folder)/'.env'
            base='ONTOOS_LLM_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1\n'
            p.write_text(base+'ONTOOS_LLM_API_KEY="synthetic-test-key-only" # comment\nOTHER=ignored\n')
            self.assertEqual(ontoos_values(p),'synthetic-test-key-only')
            for address in ['http://192.168.18.113/v1','https://dashscope-intl.aliyuncs.com/compatible-mode/v1','https://dashscope.aliyuncs.com.evil.example/compatible-mode/v1']:
                p.write_text('ONTOOS_LLM_BASE_URL='+address+'\nONTOOS_LLM_API_KEY=synthetic\n')
                with self.assertRaisesRegex(ValueError,'provider/region'): ontoos_values(p)
            p.write_text(base+'ONTOOS_LLM_API_KEY=first\nONTOOS_LLM_API_KEY=second\n')
            with self.assertRaisesRegex(ValueError,'Ambiguous'): ontoos_values(p)
            p.write_text(base+'ONTOOS_LLM_API_KEY=\'$(touch forbidden)\'\n')
            self.assertEqual(ontoos_values(p),'$(touch forbidden)')
            self.assertFalse((Path(folder)/'forbidden').exists())

    def test_config_reference_uses_only_authorized_source(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as folder:
            p=Path(folder)/'config.json'
            c={'provider':'bailian','region':'cn-beijing','model':CURRENT_MODEL,
               'syntheticOnly':True,'maxCostCny':1,'credentialSource':'ontoos_bailian_D35'}
            p.write_text(json.dumps(c));p.chmod(0o600)
            with patch('cloud_config.ontoos_values',return_value='synthetic-test-key-only'):
                loaded=read_config(p)
                self.assertEqual(loaded['endpoint'],BEIJING_NATIVE_ENDPOINT)
                self.assertEqual(loaded['model'],'text-embedding-v4')
                c['endpoint']='https://evil.example';p.write_text(json.dumps(c))
                with self.assertRaisesRegex(ValueError,'Ambiguous'): read_config(p)
                del c['endpoint'];c['model']='bge-m3';p.write_text(json.dumps(c))
                with self.assertRaisesRegex(ValueError,'scope'): read_config(p)
            p.chmod(0o644)
            with self.assertRaisesRegex(ValueError,'owner-only'): read_config(p)

    def test_failure_reporting_does_not_include_provider_message(self):
        import httpx
        secret='synthetic-secret-not-to-display'
        response=httpx.Response(403,json={'code':'AccessDenied','message':'No access to this model; key='+secret})
        result=safe_failure(response)
        self.assertEqual(result['category'],'model_access_denied')
        self.assertNotIn(secret,json.dumps(result))
        self.assertEqual(result['providerCode'],'AccessDenied')
        self.assertEqual(safe_failure(httpx.Response(403,text='<html>blocked</html>'))['category'],'non_json_response')

    def test_model_change_preserves_prior_reservations_and_one_shared_cap(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as folder:
            p=Path(folder)/'ledger.json'
            prior={'id':'synthetic-legacy-id','at':1,'reservedTokens':1999998,'reservedMicrosCny':999999,'state':'http_403'}
            p.write_text(json.dumps({'schemaVersion':1,'model':'qwen3.7-text-embedding','limitMicrosCny':1000000,'reservations':[prior]}))
            p.chmod(0o600)
            budget=Budget(p)
            summary=budget.summary()
            self.assertEqual(summary['requests'],1)
            self.assertEqual(summary['reservedUpperBoundCny'],0.999999)
            converted=json.loads(p.read_text())
            self.assertEqual(converted['schemaVersion'],2)
            self.assertEqual(converted['reservations'][0],{**prior,'model':'qwen3.7-text-embedding'})
            with self.assertRaisesRegex(ValueError,'budget exhausted'): budget.reserve(['synthetic new model query'])
            self.assertEqual(budget.summary()['requests'],1)
            with self.assertRaisesRegex(ValueError,'D36'): Budget(p,model='unapproved-model')

if __name__=='__main__': unittest.main()
