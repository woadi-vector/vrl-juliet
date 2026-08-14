#!/usr/bin/env python3
"""
Idempotent boto3 deploy of Juliet's core agent to Amazon Bedrock AgentCore Runtime,
building the ARM64 image in AWS CodeBuild (no local Docker). Realizes DEPLOY.md
steps 1-6. Run phase by phase (safe to re-run):

    python deploy/agentcore/deploy.py prep       # IAM roles + ECR + Secrets Manager
    python deploy/agentcore/deploy.py build       # zip -> S3 -> CodeBuild ARM64 -> ECR
    python deploy/agentcore/deploy.py runtime      # create AgentCore runtime, wait READY
    python deploy/agentcore/deploy.py schedule     # EventBridge sweep (every 30m work hrs)
    python deploy/agentcore/deploy.py test         # invoke {"action":"chat"} and print reply
    python deploy/agentcore/deploy.py status       # print all resource state

Config comes from .env (never printed). Region us-east-2, account from STS.
"""
import io, json, os, sys, time, zipfile, pathlib

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-2"
REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]

NAME = "juliet_core"
ECR_REPO = "juliet-agentcore"
SECRET_ID = "juliet/agentcore"
EXEC_ROLE = "juliet-agentcore-exec"
CODEBUILD_ROLE = "juliet-codebuild"
SCHED_ROLE = "juliet-scheduler-role"
CODEBUILD_PROJECT = "juliet-agentcore-build"
SCHEDULE_NAME = "juliet-sweep-workhours"

sess = boto3.Session(region_name=REGION)
sts = sess.client("sts")
iam = sess.client("iam")
ecr = sess.client("ecr")
s3 = sess.client("s3")
cb = sess.client("codebuild")
sm = sess.client("secretsmanager")
acc = sess.client("bedrock-agentcore-control")
sched = sess.client("scheduler")
lam = sess.client("lambda")
apigw = sess.client("apigatewayv2")

ACCOUNT = sts.get_caller_identity()["Account"]
ECR_URI = f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{ECR_REPO}"
BUCKET = f"juliet-agentcore-src-{ACCOUNT}"
STATE = REPO_ROOT / "deploy" / "agentcore" / ".deploy-state.json"


def log(m):
    print(m, flush=True)


def load_env():
    env = {}
    for line in (REPO_ROOT / ".env").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
    return env


def save_state(**kw):
    cur = {}
    if STATE.exists():
        cur = json.loads(STATE.read_text())
    cur.update(kw)
    STATE.write_text(json.dumps(cur, indent=2))
    return cur


def get_state():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


# ---------------- prep: IAM + ECR + Secrets ----------------
def ensure_role(name, trust, policy_name, policy):
    try:
        iam.create_role(RoleName=name, AssumeRolePolicyDocument=json.dumps(trust),
                        Description="Juliet AgentCore deploy")
        log(f"  created role {name}")
    except ClientError as e:
        if e.response["Error"]["Code"] != "EntityAlreadyExists":
            raise
        iam.update_assume_role_policy(RoleName=name, PolicyDocument=json.dumps(trust))
        log(f"  role {name} exists")
    iam.put_role_policy(RoleName=name, PolicyName=policy_name, PolicyDocument=json.dumps(policy))
    return iam.get_role(RoleName=name)["Role"]["Arn"]


def phase_prep():
    log("PREP: IAM roles + ECR + Secrets Manager")
    exec_trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "bedrock-agentcore.amazonaws.com"},
        "Action": "sts:AssumeRole",
        "Condition": {"StringEquals": {"aws:SourceAccount": ACCOUNT},
                      "ArnLike": {"aws:SourceArn": f"arn:aws:bedrock-agentcore:{REGION}:{ACCOUNT}:*"}}}]}
    exec_policy = {"Version": "2012-10-17", "Statement": [
        {"Sid": "InvokeModels", "Effect": "Allow",
         "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
         "Resource": ["arn:aws:bedrock:*::foundation-model/*",
                      f"arn:aws:bedrock:{REGION}:{ACCOUNT}:inference-profile/*",
                      f"arn:aws:bedrock:*:{ACCOUNT}:inference-profile/*"]},
        {"Sid": "Secret", "Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:{SECRET_ID}-*"},
        {"Sid": "EcrPull", "Effect": "Allow",
         "Action": ["ecr:GetAuthorizationToken", "ecr:BatchCheckLayerAvailability",
                    "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"], "Resource": "*"},
        {"Sid": "Logs", "Effect": "Allow",
         "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents",
                    "logs:DescribeLogStreams"], "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:*"},
        {"Sid": "Otel", "Effect": "Allow",
         "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords", "cloudwatch:PutMetricData"],
         "Resource": "*"}]}
    exec_arn = ensure_role(EXEC_ROLE, exec_trust, EXEC_ROLE, exec_policy)

    cb_trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "codebuild.amazonaws.com"},
        "Action": "sts:AssumeRole"}]}
    cb_policy = {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": "*"},
        {"Effect": "Allow", "Action": ["s3:GetObject", "s3:GetObjectVersion", "s3:GetBucketLocation"],
         "Resource": [f"arn:aws:s3:::{BUCKET}", f"arn:aws:s3:::{BUCKET}/*"]},
        {"Effect": "Allow", "Action": ["ecr:GetAuthorizationToken"], "Resource": "*"},
        {"Effect": "Allow", "Action": ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload",
                                        "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart",
                                        "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"],
         "Resource": f"arn:aws:ecr:{REGION}:{ACCOUNT}:repository/{ECR_REPO}"}]}
    cb_arn = ensure_role(CODEBUILD_ROLE, cb_trust, CODEBUILD_ROLE, cb_policy)

    try:
        ecr.create_repository(repositoryName=ECR_REPO, imageScanningConfiguration={"scanOnPush": False})
        log(f"  created ECR repo {ECR_REPO}")
    except ClientError as e:
        if e.response["Error"]["Code"] != "RepositoryAlreadyExistsException":
            raise
        log(f"  ECR repo {ECR_REPO} exists")

    env = load_env()
    secret = {
        "SUPABASE_URL": env["SUPABASE_URL"],
        "SUPABASE_SERVICE_ROLE_KEY": env["SUPABASE_SERVICE_ROLE_KEY"],
        "JULIET_USER_ID": env["JULIET_USER_ID"],
        "JULIET_WORKSPACE_ID": env["JULIET_WORKSPACE_ID"],
        "JULIET_MODEL_ID": env.get("JULIET_MODEL_ID", "us.anthropic.claude-sonnet-4-6"),
        "AWS_REGION": REGION,
        "SAM_API_KEY": env.get("SAM_API_KEY", ""),
        "CALLE_DISABLED": "1",
    }
    try:
        sm.create_secret(Name=SECRET_ID, SecretString=json.dumps(secret))
        log(f"  created secret {SECRET_ID}")
    except ClientError as e:
        if e.response["Error"]["Code"] != "ResourceExistsException":
            raise
        sm.put_secret_value(SecretId=SECRET_ID, SecretString=json.dumps(secret))
        log(f"  updated secret {SECRET_ID}")

    save_state(account=ACCOUNT, exec_arn=exec_arn, codebuild_arn=cb_arn, ecr_uri=ECR_URI)
    log(f"  exec role: {exec_arn}")
    log("PREP done.")


# ---------------- build: zip -> S3 -> CodeBuild ----------------
def make_source_zip():
    buf = io.BytesIO()
    includes = ["package.json", "package-lock.json", "tsconfig.json",
                "deploy/agentcore/Dockerfile"]
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for rel in includes:
            z.write(REPO_ROOT / rel, rel)
        for p in (REPO_ROOT / "src").rglob("*"):
            if p.is_file():
                z.write(p, str(p.relative_to(REPO_ROOT)).replace("\\", "/"))
    buf.seek(0)
    return buf.read()


BUILDSPEC = """version: 0.2
phases:
  pre_build:
    commands:
      - aws ecr get-login-password --region $AWS_DEFAULT_REGION | docker login --username AWS --password-stdin $ECR_URI
  build:
    commands:
      - docker build -f deploy/agentcore/Dockerfile -t $ECR_URI:latest .
  post_build:
    commands:
      - docker push $ECR_URI:latest
"""


def phase_build():
    log("BUILD: zip -> S3 -> CodeBuild (ARM64) -> ECR")
    st = get_state()
    # S3 bucket
    try:
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        log(f"  created bucket {BUCKET}")
    except ClientError as e:
        if e.response["Error"]["Code"] not in ("BucketAlreadyOwnedByYou", "BucketAlreadyExists"):
            raise
        log(f"  bucket {BUCKET} exists")
    zip_bytes = make_source_zip()
    s3.put_object(Bucket=BUCKET, Key="source.zip", Body=zip_bytes)
    log(f"  uploaded source.zip ({len(zip_bytes)} bytes)")

    project_cfg = dict(
        name=CODEBUILD_PROJECT,
        source={"type": "S3", "location": f"{BUCKET}/source.zip", "buildspec": BUILDSPEC},
        artifacts={"type": "NO_ARTIFACTS"},
        environment={
            "type": "ARM_CONTAINER",
            "image": "aws/codebuild/amazonlinux2-aarch64-standard:3.0",
            "computeType": "BUILD_GENERAL1_LARGE",
            "privilegedMode": True,
            "environmentVariables": [
                {"name": "ECR_URI", "value": ECR_URI},
                {"name": "AWS_DEFAULT_REGION", "value": REGION},
            ],
        },
        serviceRole=st["codebuild_arn"],
    )
    try:
        cb.create_project(**project_cfg)
        log(f"  created CodeBuild project {CODEBUILD_PROJECT}")
    except ClientError as e:
        if e.response["Error"]["Code"] != "ResourceAlreadyExistsException":
            raise
        cb.update_project(**project_cfg)
        log(f"  updated CodeBuild project {CODEBUILD_PROJECT}")

    build_id = cb.start_build(projectName=CODEBUILD_PROJECT)["build"]["id"]
    log(f"  started build {build_id}")
    save_state(build_id=build_id)
    deadline = time.time() + 540
    while time.time() < deadline:
        b = cb.batch_get_builds(ids=[build_id])["builds"][0]
        st_ = b["buildStatus"]
        phase = b.get("currentPhase", "?")
        log(f"    {st_} / {phase}")
        if st_ != "IN_PROGRESS":
            if st_ == "SUCCEEDED":
                log("  BUILD SUCCEEDED — image pushed to ECR.")
                save_state(image_built=True)
                return
            raise SystemExit(f"BUILD {st_}. See CodeBuild logs for project {CODEBUILD_PROJECT}.")
        time.sleep(15)
    log("  build still running; re-run `build` phase to keep polling.")


# ---------------- runtime ----------------
def phase_runtime():
    log("RUNTIME: create_agent_runtime -> wait READY")
    st = get_state()
    existing = None
    for r in acc.list_agent_runtimes().get("agentRuntimes", []):
        if r.get("agentRuntimeName") == NAME:
            existing = r
            break
    env_vars = {"SECRET_ID": SECRET_ID, "AWS_REGION": REGION}
    artifact = {"containerConfiguration": {"containerUri": f"{ECR_URI}:latest"}}
    net = {"networkMode": "PUBLIC"}
    proto = {"serverProtocol": "HTTP"}
    if existing:
        arn = existing["agentRuntimeArn"]
        acc.update_agent_runtime(agentRuntimeId=existing["agentRuntimeId"],
                                 agentRuntimeArtifact=artifact, roleArn=st["exec_arn"],
                                 networkConfiguration=net, protocolConfiguration=proto,
                                 environmentVariables=env_vars)
        log(f"  updated existing runtime {arn}")
    else:
        resp = acc.create_agent_runtime(agentRuntimeName=NAME, agentRuntimeArtifact=artifact,
                                        roleArn=st["exec_arn"], networkConfiguration=net,
                                        protocolConfiguration=proto, environmentVariables=env_vars)
        arn = resp["agentRuntimeArn"]
        log(f"  created runtime {arn}")
    save_state(runtime_arn=arn)
    rid = arn.split("/")[-1]
    deadline = time.time() + 300
    while time.time() < deadline:
        d = acc.get_agent_runtime(agentRuntimeId=rid)
        s_ = d.get("status")
        log(f"    status={s_}")
        if s_ in ("READY", "CREATE_FAILED", "UPDATE_FAILED", "FAILED"):
            if s_ == "READY":
                log(f"  RUNTIME READY: {arn}")
            else:
                raise SystemExit(f"runtime {s_}: {d.get('statusReason','')}")
            return
        time.sleep(10)
    log("  runtime still provisioning; re-run `runtime` to keep polling.")


# ---------------- schedule ----------------
def phase_schedule():
    log("SCHEDULE: EventBridge sweep every 30m, 08-18 Mon-Fri America/Chicago")
    st = get_state()
    runtime_arn = st["runtime_arn"]
    rid = runtime_arn.split("/")[-1]
    sched_trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "scheduler.amazonaws.com"},
        "Action": "sts:AssumeRole", "Condition": {"StringEquals": {"aws:SourceAccount": ACCOUNT}}}]}
    sched_policy = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Action": "bedrock-agentcore:InvokeAgentRuntime",
        "Resource": [runtime_arn, f"{runtime_arn}/*"]}]}
    sched_arn = ensure_role(SCHED_ROLE, sched_trust, SCHED_ROLE, sched_policy)
    time.sleep(8)  # let the role propagate before Scheduler validates it
    payload = json.dumps({"action": "sweep"})
    target_input = json.dumps({
        "AgentRuntimeArn": runtime_arn,
        "RuntimeSessionId": "scheduled-sweep-0000000000000000000000000000000000",
        "Payload": payload,
    })
    params = dict(
        Name=SCHEDULE_NAME,
        ScheduleExpression="cron(0/30 8-18 ? * MON-FRI *)",
        ScheduleExpressionTimezone="America/Chicago",
        FlexibleTimeWindow={"Mode": "OFF"},
        Target={"Arn": "arn:aws:scheduler:::aws-sdk:bedrockagentcore:invokeAgentRuntime",
                "RoleArn": sched_arn, "Input": target_input},
    )
    try:
        sched.create_schedule(**params)
        log(f"  created schedule {SCHEDULE_NAME}")
    except ClientError as e:
        if e.response["Error"]["Code"] != "ConflictException":
            raise
        sched.update_schedule(**params)
        log(f"  updated schedule {SCHEDULE_NAME}")
    log("SCHEDULE done.")


# ---------------- test ----------------
def phase_test():
    log("TEST: invoke {\"action\":\"chat\"}")
    st = get_state()
    rt = sess.client("bedrock-agentcore")
    resp = rt.invoke_agent_runtime(
        agentRuntimeArn=st["runtime_arn"],
        runtimeSessionId="deploy-smoke-000000000000000000000000000000000000",
        payload=json.dumps({"action": "chat", "prompt": "In one sentence, what is my most urgent item?"}),
    )
    body = resp["response"].read()
    log("  response: " + body.decode("utf-8", "replace")[:800])


# ---------------- proxy: signed Function URL Lambda for the UI ----------------
PROXY_FN = "juliet-agent-proxy"
PROXY_ROLE = "juliet-proxy-lambda"


def _zip_lambda():
    lam_dir = REPO_ROOT / "deploy" / "agentcore" / "lambda"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in lam_dir.rglob("*"):
            if p.is_file():
                z.write(p, str(p.relative_to(lam_dir)).replace("\\", "/"))
    buf.seek(0)
    return buf.read()


def phase_proxy():
    log("PROXY: signed Function URL Lambda (browser -> InvokeAgentRuntime chat)")
    st = get_state()
    runtime_arn = st["runtime_arn"]
    allow_origin = os.environ.get("PROXY_ALLOW_ORIGIN", "*")

    trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"},
        "Action": "sts:AssumeRole"}]}
    policy = {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": "bedrock-agentcore:InvokeAgentRuntime",
         "Resource": [runtime_arn, f"{runtime_arn}/*"]},
        {"Effect": "Allow", "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": "*"}]}
    role_arn = ensure_role(PROXY_ROLE, trust, PROXY_ROLE, policy)

    zip_bytes = _zip_lambda()
    s3.put_object(Bucket=BUCKET, Key="proxy.zip", Body=zip_bytes)
    log(f"  uploaded proxy.zip ({len(zip_bytes)} bytes)")

    supa = load_env()["SUPABASE_URL"].rstrip("/")
    env = {"Variables": {
        "AGENT_RUNTIME_ARN": runtime_arn,
        "ALLOW_ORIGIN": allow_origin,
        "SUPABASE_ISSUER": f"{supa}/auth/v1",
        "SUPABASE_JWKS_URL": f"{supa}/auth/v1/.well-known/jwks.json",
    }}
    cfg = dict(FunctionName=PROXY_FN, Runtime="nodejs22.x", Role=role_arn,
               Handler="index.handler", Timeout=120, MemorySize=256, Environment=env)
    # create (retry while the new role propagates), else update code + config
    try:
        for attempt in range(6):
            try:
                lam.create_function(Code={"S3Bucket": BUCKET, "S3Key": "proxy.zip"}, **cfg)
                log(f"  created function {PROXY_FN}")
                break
            except ClientError as e:
                if e.response["Error"]["Code"] == "InvalidParameterValueException" and attempt < 5:
                    log("    waiting for role to propagate…")
                    time.sleep(8)
                    continue
                raise
    except ClientError as e:
        if e.response["Error"]["Code"] != "ResourceConflictException":
            raise
        lam.update_function_code(FunctionName=PROXY_FN, S3Bucket=BUCKET, S3Key="proxy.zip")
        lam.get_waiter("function_updated").wait(FunctionName=PROXY_FN)
        lam.update_function_configuration(**cfg)
        lam.get_waiter("function_updated").wait(FunctionName=PROXY_FN)
        log(f"  updated function {PROXY_FN}")

    # Public ingress is the API Gateway HTTP API (`deploy.py apigw`) — public Lambda
    # Function URLs are blocked by an org SCP, so we don't create one.
    lam.get_waiter("function_updated").wait(FunctionName=PROXY_FN)
    log("  Lambda updated with Supabase JWT gate. Ingress = HTTP API (deploy.py apigw).")
    log("PROXY done.")


# ---------------- apigw: public HTTP API in front of the proxy Lambda ----------------
# Public Lambda Function URLs are blocked by an org SCP (lambda:FunctionUrlAuthType
# == NONE deny), so an HTTP API is the public ingress. Same Lambda, same behavior;
# the Lambda handles CORS + OPTIONS itself so no APIGW CORS config is needed.
API_NAME = "juliet-agent-proxy-api"


def phase_apigw():
    log("APIGW: public HTTP API -> proxy Lambda")
    fn = lam.get_function(FunctionName=PROXY_FN)["Configuration"]["FunctionArn"]
    existing = next((a for a in apigw.get_apis().get("Items", []) if a["Name"] == API_NAME), None)
    if existing:
        api_id, endpoint = existing["ApiId"], existing["ApiEndpoint"]
        log(f"  API {API_NAME} exists ({api_id})")
    else:
        r = apigw.create_api(Name=API_NAME, ProtocolType="HTTP", Target=fn)  # quick-create: integ+route+stage+perm
        api_id, endpoint = r["ApiId"], r["ApiEndpoint"]
        log(f"  created API {api_id}")
    # Ensure API Gateway may invoke the Lambda (quick-create usually adds this).
    try:
        lam.add_permission(FunctionName=PROXY_FN, StatementId="ApiGwInvoke",
                           Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
                           SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{api_id}/*")
    except ClientError as e:
        if e.response["Error"]["Code"] != "ResourceConflictException":
            raise
    save_state(proxy_url=endpoint + "/")
    log(f"  PROXY (HTTP API) URL: {endpoint}/")
    log("APIGW done.")


def phase_status():
    st = get_state()
    log(json.dumps(st, indent=2))
    try:
        for r in acc.list_agent_runtimes().get("agentRuntimes", []):
            if r.get("agentRuntimeName") == NAME:
                log(f"runtime status: {r.get('status')}  arn={r.get('agentRuntimeArn')}")
    except ClientError as e:
        log(f"list runtimes: {e}")


PHASES = {"prep": phase_prep, "build": phase_build, "runtime": phase_runtime,
          "schedule": phase_schedule, "proxy": phase_proxy, "apigw": phase_apigw,
          "test": phase_test, "status": phase_status}

if __name__ == "__main__":
    ph = sys.argv[1] if len(sys.argv) > 1 else ""
    if ph not in PHASES:
        print(f"usage: deploy.py [{'|'.join(PHASES)}]")
        sys.exit(1)
    log(f"account={ACCOUNT} region={REGION}")
    PHASES[ph]()
