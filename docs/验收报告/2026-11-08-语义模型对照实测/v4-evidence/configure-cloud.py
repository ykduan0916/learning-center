"""User-run local credential entry. No network access, no production .env access."""
import getpass
import json
import os
import re
from pathlib import Path
from cloud_config import CURRENT_MODEL

destination = Path(__file__).resolve().parent / 'cloud.private.json'
print('为学习中心语义检索合成评测配置百炼北京地域按量 API。')
print('费用上限1元；不会读取个人笔记，也不会修改正式应用配置。')
print('在百炼控制台创建本项目专用 API Key，查询北京地域业务空间 ID。')
print('Key 获取说明：https://help.aliyun.com/zh/model-studio/get-api-key')
if destination.exists():
    raise SystemExit('已有私有配置，保留原文件；如需更换请先说明。')
workspace = input('北京地域业务空间 ID：').strip()
if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]{0,100}', workspace):
    raise SystemExit('业务空间 ID 格式不合法，未保存。')
key = getpass.getpass('项目专用 API Key（输入不显示）：').strip()
if len(key) < 16 or any(c.isspace() for c in key):
    raise SystemExit('API Key 格式不合法，未保存。')
payload={'provider':'bailian','region':'cn-beijing','model':CURRENT_MODEL,
         'workspaceId':workspace,'apiKey':key,'maxCostCny':1,'syntheticOnly':True}
fd=os.open(destination,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as out:
    json.dump(payload,out,ensure_ascii=False)
    out.write('\n')
print('已保存到项目私有评测配置。请回到聊天回复“已配置”；无需粘贴密钥。')
