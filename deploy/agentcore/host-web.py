#!/usr/bin/env python3
"""
Host the built juliet-web (dist/) on AWS Amplify — HTTPS, public, fast manual
(zip) deploy. Idempotent: reuses the app/branch, ships a new deployment each run.

    python deploy/agentcore/host-web.py

Prints the public URL. SPA client-routing is handled by a 404->index.html rewrite.
"""
import io, pathlib, sys, time, urllib.request, zipfile

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-2"
REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]  # juliet-strands
DIST = REPO_ROOT / "juliet-web" / "dist"
APP_NAME = "juliet-command-center"
# Canonical Amplify SPA rewrite: any path without a static-asset extension serves
# index.html with 200, so client-side routes (and refreshes on /today) work.
SPA_RULE = {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200",
}

amp = boto3.client("amplify", region_name=REGION)


def main():
    if not (DIST / "index.html").exists():
        sys.exit(f"No build at {DIST}. Run `npm run build` in juliet-web first.")

    app = next((a for a in amp.list_apps().get("apps", []) if a["name"] == APP_NAME), None)
    if app:
        app_id = app["appId"]
        print(f"reusing app {APP_NAME} ({app_id})")
        # make sure the SPA rewrite is present
        try:
            amp.update_app(appId=app_id, customRules=[SPA_RULE])
        except ClientError as e:
            print("update_app rules:", e)
    else:
        r = amp.create_app(name=APP_NAME, platform="WEB", customRules=[SPA_RULE])
        app_id = r["app"]["appId"]
        print(f"created app {APP_NAME} ({app_id})")

    try:
        amp.get_branch(appId=app_id, branchName="main")
    except ClientError:
        amp.create_branch(appId=app_id, branchName="main", stage="PRODUCTION")
        print("created branch main")

    # zip dist/
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in DIST.rglob("*"):
            if p.is_file():
                z.write(p, str(p.relative_to(DIST)).replace("\\", "/"))
    buf.seek(0)
    data = buf.read()
    print(f"packaged dist/ ({len(data)} bytes)")

    dep = amp.create_deployment(appId=app_id, branchName="main")
    job_id, up_url = dep["jobId"], dep["zipUploadUrl"]
    urllib.request.urlopen(urllib.request.Request(up_url, data=data, method="PUT"))
    amp.start_deployment(appId=app_id, branchName="main", jobId=job_id)
    print(f"started deployment job {job_id}")

    deadline = time.time() + 300
    status = "PENDING"
    while time.time() < deadline:
        status = amp.get_job(appId=app_id, branchName="main", jobId=job_id)["job"]["summary"]["status"]
        print("  ", status)
        if status in ("SUCCEED", "FAILED", "CANCELLED"):
            break
        time.sleep(6)

    url = f"https://main.{app_id}.amplifyapp.com"
    print(f"\nstatus: {status}")
    print(f"URL: {url}")
    if status != "SUCCEED":
        sys.exit(1)


if __name__ == "__main__":
    main()
