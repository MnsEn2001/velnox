#!/usr/bin/env python3
"""Local, single-job Codex runner. No HTTP listener, no polling, no automatic publish."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".velnox-agent"
BRANCH = "velnox/agent-staging"
TIMEOUT = 22 * 60
STEP = """Work on exactly one small Velnox staging task, taking the latest .ai/PROGRESS.md and Docs-Main/PROGRAMME/WORK-ITEMS.psv as the checkpoint. Read AGENTS.md before editing. Prefer the next local account/auth integration gate whose prerequisites are met. Preserve existing work, Cloudflare Free, the three Pages sites, separate staging data, and Stripe Sandbox only. Do not deploy, push, change Git config or credentials, alter these runner scripts, use production, activate billing, access raw credentials, or invoke other agents. Do not change authentication provider or security boundaries merely to get tests to pass. Run relevant local checks; record what changed, checks and blockers in .ai/PROGRESS.md. If the next step is blocked, stop and explain, without inventing a successful outcome."""
BASE_ENV = {
    "PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME",
    "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS", "SSL_CERT_FILE", "SSL_CERT_DIR", "LD_LIBRARY_PATH",
    "VELNOX_QA_PG_BIN", "PLAYWRIGHT_MODULE", "VELNOX_QA_CHROMIUM_MODULE",
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY",
}

class Blocked(RuntimeError):
    pass

def state_dir():
    if STATE.is_symlink():
        raise Blocked("Use a real private state directory.")
    STATE.mkdir(exist_ok=True,mode=0o700)
    if STATE.stat().st_uid!=os.getuid() or STATE.stat().st_mode & 0o077:
        raise Blocked("Local runner state must be private to this user.")

def child_env(agent_home=None):
    clean={name:value for name,value in os.environ.items() if name in BASE_ENV}
    if agent_home is not None:
        clean["CODEX_HOME"]=str(agent_home)
    # No OPENAI_API_KEY, CODEX_API_KEY, stage DSNs, Cloudflare tokens, GitHub tokens or checkout credentials.
    return clean

def codex_home():
    raw=os.environ.get("VELNOX_CODEX_HOME")
    if not raw:
        raise Blocked("Set VELNOX_CODEX_HOME to an independently authenticated writable Codex home. Do not copy credentials.")
    home=Path(raw).expanduser().resolve()
    if not home.is_dir() or home==ROOT or ROOT in home.parents:
        raise Blocked("Use a separate, writable Codex home outside the checkout.")
    try:
        with tempfile.TemporaryFile(dir=home):
            pass
    except OSError as exc:
        raise Blocked("Codex home is not writable.") from exc
    return home

def run(args,env,timeout=25,**kwargs):
    return subprocess.run(args,cwd=ROOT,env=env,timeout=timeout,stdin=subprocess.DEVNULL,
                          check=False,**kwargs)

def command(write=False):
    return ["codex","-a","never","exec","--ephemeral","--ignore-user-config","--color","never",
            "--sandbox","workspace-write" if write else "read-only","--cd",str(ROOT),
            "-c",'sandbox_workspace_write.network_access=false',
            "-c",'shell_environment_policy.inherit="core"']

def auth():
    if not shutil.which("codex"):
        raise Blocked("Codex CLI is not installed.")
    home=codex_home()
    env=child_env(home)
    probe=run(["codex","login","status"],env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    if probe.returncode or "Logged in using ChatGPT" not in probe.stdout:
        raise Blocked("The dedicated Codex profile has no verified ChatGPT sign-in. No API key fallback.")
    return env

def probe():
    env=auth()
    p=run(command()+["--skip-git-repo-check","Reply with exactly VELNOX_RUNNER_OK without using tools."],
          env,timeout=70,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    if p.returncode or p.stdout.strip()!="VELNOX_RUNNER_OK":
        raise Blocked("Codex execution could not be verified; no service was installed.")
    print("PASS Codex non-interactive execution")

def checkout():
    if not (ROOT/"Docs-Main/PROGRAMME/WORK-ITEMS.psv").is_file():
        raise Blocked("No Velnox work plan found.")
    if (ROOT/".codex/config.toml").exists() or (ROOT/".codex/hooks.json").exists() or (ROOT/".mcp.json").exists():
        raise Blocked("Remove unreviewed agent configuration from the isolated runner checkout.")
    branch=run(["git","branch","--show-current"],child_env(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    if branch.returncode or branch.stdout.strip()!=BRANCH:
        raise Blocked("Use a dedicated checkout on velnox/agent-staging, not main.")
    worktree=run(["git","status","--porcelain","--untracked-files=normal"],child_env(),
                 stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    if worktree.returncode or worktree.stdout.strip():
        raise Blocked("Checkout has unpublished changes. Review and save them before another agent run.")

def save(value):
    with tempfile.NamedTemporaryFile(dir=STATE,mode="w",encoding="utf-8",delete=False) as f:
        json.dump(value,f,ensure_ascii=False)
        tmp=Path(f.name)
    os.replace(tmp,STATE/"last.json")

def enqueue():
    state_dir()
    f=os.open(STATE/"pending",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    os.close(f)
    print("Queued one fixed Velnox staging job. No service was started by this command.")

def work():
    state_dir()
    lock=os.open(STATE/"worker.lock",os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(lock)
        return 0
    try:
        try:
            (STATE/"pending").unlink()
        except FileNotFoundError:
            return 0
        try:
            checkout()
            env=auth()
            save({"state":"running"})
            output=STATE/"last-agent.md"
            # Owned scratch output only. No commits, push or deployment in this runner.
            result=run(command(write=True)+["--output-last-message",str(output),STEP],
                       env,timeout=TIMEOUT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            if result.returncode:
                save({"state":"failed","exit":result.returncode})
                return 1
            qa=run(["python3","scripts/continue-velnox.py","--through","buyer-edge"],
                   child_env(),timeout=18*60,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            if qa.returncode:
                save({"state":"tests_failed","exit":qa.returncode})
                return 1
            save({"state":"review_required","qa":"buyer-edge"})
            print("Local gate passed; review the worktree. No branch was pushed.")
            return 0
        except (Blocked,subprocess.TimeoutExpired,OSError) as exc:
            save({"state":"blocked","reason":str(exc) if isinstance(exc,Blocked) else type(exc).__name__})
            return 2
    finally:
        os.close(lock)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["probe","enqueue","work","status"])
    args=parser.parse_args()
    try:
        if args.action=="probe": probe()
        elif args.action=="enqueue": enqueue()
        elif args.action=="work": return work()
        else:
            state_dir()
            last=STATE/"last.json"
            print(last.read_text() if last.is_file() and not last.is_symlink() else "No agent run recorded.")
    except (Blocked,OSError,subprocess.TimeoutExpired) as error:
        print(str(error) if isinstance(error,Blocked) else type(error).__name__,file=sys.stderr)
        return 2
    return 0

if __name__=="__main__":
    raise SystemExit(main())
