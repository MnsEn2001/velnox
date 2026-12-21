#!/usr/bin/env python3
"""Velnox local QA continuation. Fixed commands; no polling, AI calls, or deploy."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
STATE_DIR = ".velnox-qa"
STEPS = (
    ("foundation", (
        ("python3", "scripts/check-velnox-programme.py"),
        ("pnpm", "run", "typecheck"),
        ("pnpm", "run", "test"),
        ("pnpm", "run", "openapi:check"),
    )),
    ("catalog", (("node", "--test", "apps/pages-catalog-gateway/src/worker.test.mjs"),)),
    ("buyer-edge", (("bash", "scripts/verify-buyer-edge-local.sh"),)),
    ("commerce", (("bash", "scripts/verify-commerce-local.sh"),)),
)
INPUT_DIRS = ("apps", "services", "packages", "database", "scripts", "contracts", "Docs-Main/PROGRAMME")
ROOT_INPUTS = ("package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json")
EXCLUDE = {"node_modules", "dist", "out", "build", "coverage", ".next", ".wrangler", ".build",
           ".dart_tool", ".gradle", ".git", "__pycache__", ".velnox-qa"}
PUBLIC_ENV = {"PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LD_LIBRARY_PATH", "SYSTEMROOT",
              "VELNOX_QA_PG_BIN", "PLAYWRIGHT_MODULE", "VELNOX_QA_CHROMIUM_MODULE"}
FORMAT = 1

def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def safe_input(p):
    return not p.is_symlink() and not p.name.startswith((".env", ".dev.vars")) and (
        p.suffix not in {".key", ".pem", ".p12", ".pfx", ".jks", ".keystore", ".bks"}
    )

def source_stamp(root):
    records = [root / name for name in ROOT_INPUTS if (root / name).is_file() and safe_input(root / name)]
    for name in INPUT_DIRS:
        base = root / name
        if base.is_symlink():
            raise ValueError("QA refuses a symlinked source root")
        for folder, dirs, files in os.walk(base, followlinks=False):
            parent = Path(folder)
            dirs[:] = [d for d in dirs if d not in EXCLUDE and safe_input(parent / d)]
            records.extend(parent / n for n in files if safe_input(parent / n))
    h = hashlib.sha256()
    for path in sorted(records):
        if not path.is_file():
            continue
        h.update(os.fsencode(path.relative_to(root)))
        h.update(b"\0")
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(65536), b""):
                h.update(chunk)
        h.update(b"\0")
    return h.hexdigest()

def load(path, stamp, restart=False):
    blank = {"format": FORMAT, "source": stamp, "steps": {}}
    if restart or not path.exists():
        return blank
    if path.is_symlink() or path.stat().st_size > 32768:
        raise ValueError("unsafe QA checkpoint")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or raw.get("format") != FORMAT or raw.get("source") != stamp:
        return blank
    saved = raw.get("steps")
    if not isinstance(saved, dict):
        raise ValueError("invalid QA checkpoint")
    for name, status in saved.items():
        if name not in dict(STEPS) or not isinstance(status, dict) or status.get("state") not in {
            "running", "passed", "failed", "interrupted"
        }:
            raise ValueError("invalid QA checkpoint step")
        if status["state"] == "passed" and status.get("exit") != 0:
            raise ValueError("invalid completed step")
    return raw

def save(path, state):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as fh:
        tmp = Path(fh.name)
        json.dump(state, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
        fh.flush()
        os.fsync(fh.fileno())
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)

def run_command(command, root):
    env = {name: val for name, val in os.environ.items() if name in PUBLIC_ENV}
    env.update({"CI": "1", "NEXT_TELEMETRY_DISABLED": "1", "WRANGLER_SEND_METRICS": "false"})
    try:
        child = subprocess.Popen(command, cwd=root, env=env, start_new_session=True)
    except OSError:
        print(f"ไม่พบเครื่องมือหรือเปิดไม่สำเร็จ: {command[0]}", flush=True)
        return 127
    try:
        code=child.wait()
        return 128-code if code<0 else code
    except KeyboardInterrupt:
        try:
            os.killpg(child.pid, signal.SIGTERM)
            child.wait(timeout=5)
        except ProcessLookupError:
            pass
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
        raise

def checkpoint(path, state, name, verdict, code=None):
    state["steps"][name]={"state":verdict,"exit":code,"checked_at":now()}
    save(path,state)

def completed(state, name):
    return state["steps"].get(name, {}).get("state") == "passed"

def report(state):
    first = next((n for n,_ in STEPS if not completed(state,n)), None)
    if first is None:
        print("ด่าน QA ในเครื่องผ่านครบแล้ว ขั้นพัฒนาถัดไป: ระบบสมัคร/เข้าสู่ระบบบน Workers และทดสอบกับ Neon staging แยก", flush=True)
    else:
        print(f"ด่าน QA ถัดไป: {first} (รันสคริปต์เดิมเพื่อต่อ)", flush=True)
    return first

def execute(root, path, state, limit, run=run_command):
    for index,(name,commands) in enumerate(STEPS):
        if index>limit:
            break
        if completed(state,name):
            print(f"SKIP {name}: ผ่านแล้วสำหรับซอร์สชุดนี้",flush=True)
            continue
        # Invalidate stale passes downstream before a failed/interrupted stage is retried.
        for later,_ in STEPS[index+1:]:
            state["steps"].pop(later,None)
        checkpoint(path,state,name,"running")
        try:
            print(f"RUN {name}",flush=True)
            for command in commands:
                code=run(command,root)
                if code:
                    checkpoint(path,state,name,"failed",code)
                    print(f"FAIL {name}: exit {code}; ไม่เริ่มขั้นถัดไป",flush=True)
                    return code
            if source_stamp(root)!=state["source"]:
                checkpoint(path,state,name,"interrupted",2)
                print("ซอร์สเปลี่ยนระหว่างการรัน กรุณารันใหม่บนซอร์สชุดล่าสุด",flush=True)
                return 2
            checkpoint(path,state,name,"passed",0)
            print(f"PASS {name}",flush=True)
        except KeyboardInterrupt:
            checkpoint(path,state,name,"interrupted",130)
            print(f"INTERRUPTED {name}: เปิดใหม่เพื่อเริ่มด่านนี้ซ้ำ",flush=True)
            return 130
    report(state)
    return 0

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    names=[name for name,_ in STEPS]
    parser.add_argument("--through", choices=names, default=names[-1], help="last local gate to execute")
    parser.add_argument("--status",action="store_true",help="print checkpoint without executing")
    parser.add_argument("--restart",action="store_true",help="discard cached passes for this run only")
    args=parser.parse_args()
    state_dir=ROOT / STATE_DIR
    if state_dir.is_symlink():
        raise SystemExit("unsafe QA directory")
    state_dir.mkdir(exist_ok=True,mode=0o700)
    lock_path=state_dir / "runner.lock"
    with os.fdopen(os.open(lock_path,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600),"r+") as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            print("มี Velnox QA อีกงานกำลังรันอยู่",flush=True)
            return 73
        path=state_dir / "state.json"
        try:
            stamp=source_stamp(ROOT)
            state=load(path,stamp,restart=args.restart)
        except (ValueError,OSError,json.JSONDecodeError):
            print("อ่านซอร์สหรือ checkpoint ไม่ได้; ไม่รันงานโดยใช้สถานะที่ตรวจไม่ได้",flush=True)
            return 2
        if args.status:
            for name,_ in STEPS:
                print(f"{name}: {state['steps'].get(name,{}).get('state','pending')}")
            report(state)
            return 0
        def interrupt(_sig,_frame):
            raise KeyboardInterrupt
        signal.signal(signal.SIGTERM,interrupt)
        return execute(ROOT,path,state,names.index(args.through))

if __name__=="__main__":
    raise SystemExit(main())
