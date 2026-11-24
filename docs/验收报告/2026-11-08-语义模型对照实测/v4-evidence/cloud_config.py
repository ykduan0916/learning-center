"""Read only the explicitly approved credential source; never execute dotenv content."""
import json
import re
import shlex
import stat
from pathlib import Path
from benchmark_common import ROOT

ONTOOS_CONFIG = Path('/Users/getui/bsg-algo-onto-os/yaml/.env')
BEIJING_COMPATIBLE_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1'
BEIJING_NATIVE_ENDPOINT = 'https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding'
CURRENT_MODEL = 'text-embedding-v4'  # User decision D36; this is not a production selection.

def ontoos_values(path=ONTOOS_CONFIG):
    wanted = {'ONTOOS_LLM_BASE_URL', 'ONTOOS_LLM_API_KEY'}
    values = {}
    for line in path.read_text().splitlines():
        match = re.match(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)', line)
        if not match or match[1] not in wanted:
            continue
        if match[1] in values:
            raise ValueError('Ambiguous OntoOS model configuration')
        try:
            parts = shlex.split(match[2], comments=True, posix=True)
        except ValueError:
            raise ValueError('Invalid OntoOS model configuration syntax') from None
        if len(parts) != 1:
            raise ValueError('Missing or ambiguous OntoOS model configuration value')
        values[match[1]] = parts[0]
    if values.get('ONTOOS_LLM_BASE_URL', '').rstrip('/') != BEIJING_COMPATIBLE_BASE:
        raise ValueError('OntoOS provider/region is outside the approved Beijing scope')
    return values.get('ONTOOS_LLM_API_KEY', '')

def read_config(path=ROOT/'cloud.private.json'):
    if not path.exists():
        raise ValueError('Private test configuration is missing')
    if stat.S_IMODE(path.stat().st_mode) & 0o077:
        raise ValueError('Private config must be owner-only (0600)')
    c = json.loads(path.read_text())
    if (c.get('provider') != 'bailian' or c.get('region') != 'cn-beijing'
            or c.get('model') != CURRENT_MODEL
            or c.get('syntheticOnly') is not True or c.get('maxCostCny') != 1):
        raise ValueError('Cloud config exceeds the approved scope')
    source = c.get('credentialSource', 'project_private')
    if source == 'ontoos_bailian_D35':
        if 'apiKey' in c or 'workspaceId' in c or 'endpoint' in c:
            raise ValueError('Ambiguous credential configuration')
        key = ontoos_values()
        endpoint = BEIJING_NATIVE_ENDPOINT
    elif source == 'project_private':
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]{0,100}', c.get('workspaceId', '')):
            raise ValueError('Invalid workspace ID')
        key = c.get('apiKey', '')
        endpoint = f'https://{c["workspaceId"]}.cn-beijing.maas.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding'
    else:
        raise ValueError('Unapproved credential source')
    if not isinstance(key, str) or len(key) < 16 or any(x.isspace() for x in key):
        raise ValueError('Invalid API key format')
    return {'provider': c['provider'], 'region': c['region'], 'model': c['model'],
            'credentialSource': source, 'apiKey': key, 'endpoint': endpoint}
