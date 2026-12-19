#!/usr/bin/env bash
# Read-only Cloudflare inventory probe via the existing cloudops runner.
# Never prints credentials; performs GET requests only.
set -euo pipefail
echo "=== cloudflare-readonly-inventory @ $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
python3 - <<'PY'
import json, os, urllib.request, urllib.error

def first(*names):
    for n in names:
        v=os.environ.get(n)
        if v and v.strip():
            return v.strip(), n
    return "", ""

token, token_name = first("CF_API_TOKEN","CLOUDFLARE_API_TOKEN","CLOUDFLARE_TOKEN")
account, account_name = first("CF_ACCOUNT_ID","CLOUDFLARE_ACCOUNT_ID")
if not token:
    candidates=sorted(k for k in os.environ if ("CLOUDFLARE" in k.upper() or k.upper().startswith("CF_")))
    print("CREDENTIAL_STATUS=missing_token")
    print("CF_ENVIRONMENT_VARIABLE_NAMES="+(",".join(candidates) if candidates else "none"))
    raise SystemExit(2)
if not account:
    print("CREDENTIAL_STATUS=token_present_account_id_missing")
    print("TOKEN_VARIABLE_NAME="+token_name)
    raise SystemExit(2)

print("CREDENTIAL_STATUS=token_and_account_id_present")
print("TOKEN_VARIABLE_NAME="+token_name)
print("ACCOUNT_ID_PRESENT=yes")

def get(path):
    req=urllib.request.Request("https://api.cloudflare.com/client/v4"+path,
        headers={"Authorization":"Bearer "+token,"Accept":"application/json"},
        method="GET")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data=json.loads(r.read().decode("utf-8"))
            return r.status, data
    except urllib.error.HTTPError as e:
        try: data=json.loads(e.read().decode("utf-8"))
        except Exception: data={}
        return e.code, data
    except Exception as e:
        return 0, {"error_type":type(e).__name__}

status, verify=get("/user/tokens/verify")
print("TOKEN_VERIFY_HTTP="+str(status))
print("TOKEN_VERIFY_STATUS="+str((verify.get("result") or {}).get("status","unknown")))
if status != 200 or not verify.get("success"):
    errs=verify.get("errors") or []
    print("TOKEN_VERIFY_ERRORS="+json.dumps([{"code":x.get("code"),"message":x.get("message")} for x in errs],ensure_ascii=False))
    raise SystemExit(3)

failure=0
for label,path in [
    ("WORKERS","/accounts/"+account+"/workers/scripts"),
    ("D1_DATABASES","/accounts/"+account+"/d1/database"),
]:
    status,data=get(path)
    print(label+"_HTTP="+str(status))
    if status == 200 and data.get("success"):
        rows=data.get("result") or []
        print(label+"_COUNT="+str(len(rows)))
        for row in rows:
            if label=="WORKERS":
                print("WORKER name="+str(row.get("id",""))+" modified_on="+str(row.get("modified_on",""))+" created_on="+str(row.get("created_on","")))
            else:
                print("D1 name="+str(row.get("name",""))+" uuid="+str(row.get("uuid",""))+" created_at="+str(row.get("created_at","")))
    else:
        failure=1
        errs=data.get("errors") or []
        print(label+"_ERRORS="+json.dumps([{"code":x.get("code"),"message":x.get("message")} for x in errs],ensure_ascii=False))
if failure:
    raise SystemExit(4)
PY
echo "=== cloudflare-readonly-inventory finished ==="
