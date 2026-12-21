import importlib.util
from pathlib import Path
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO

SPEC = importlib.util.spec_from_file_location("continue_velnox", Path(__file__).with_name("continue-velnox.py"))
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)

class ContinueTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        (self.root/"scripts").mkdir()
        (self.root/"scripts/probe.py").write_text("v1")
        self.path=self.root/"state.json"
        self.stamp=runner.source_stamp(self.root)
        self.state=runner.load(self.path,self.stamp)

    def run_gates(self, run, limit=3, state=None):
        messages=StringIO()
        with redirect_stdout(messages):
            code=runner.execute(self.root,self.path,self.state if state is None else state,limit,run)
        return code,messages.getvalue()

    def test_runs_every_gate_in_order_without_wait(self):
        cmds=[]
        code,text=self.run_gates(lambda command,_:cmds.append(command) or 0)
        self.assertEqual(code,0)
        expected=[cmd for _,cmds_in_step in runner.STEPS for cmd in cmds_in_step]
        self.assertEqual(cmds,expected)
        self.assertIn("ผ่านครบแล้ว",text)
        self.assertEqual([v["state"] for v in runner.load(self.path,self.stamp)["steps"].values()],["passed"]*4)

    def test_failure_stops_later_and_resume_skips_verified_stage(self):
        called=[]
        def fail(cmd,_):
            called.append(cmd)
            return 17 if cmd[:2]==("node","--test") else 0
        code,_=self.run_gates(fail)
        self.assertEqual(code,17)
        self.assertEqual(called[-1][:2],("node","--test"))
        state=runner.load(self.path,self.stamp)
        self.assertEqual(state["steps"]["catalog"]["state"],"failed")
        resumed=[]
        code,text=self.run_gates(lambda cmd,_:resumed.append(cmd) or 0,state=state)
        self.assertEqual(code,0)
        self.assertIn("SKIP foundation",text)
        self.assertEqual(resumed[0][:2],("node","--test"))

    def test_interruption_does_not_mark_pass(self):
        def interrupt(*_):
            raise KeyboardInterrupt
        self.assertEqual(self.run_gates(interrupt)[0],130)
        self.assertEqual(runner.load(self.path,self.stamp)["steps"]["foundation"]["state"],"interrupted")
        self.assertEqual(self.run_gates(lambda *_:0,limit=0,state=runner.load(self.path,self.stamp))[0],0)

    def test_revision_change_prevents_reusing_old_passes(self):
        self.assertEqual(self.run_gates(lambda *_:0,limit=0)[0],0)
        (self.root/"scripts/probe.py").write_text("v2")
        self.assertEqual(runner.load(self.path,runner.source_stamp(self.root))["steps"],{})

    def test_edit_during_run_does_not_issue_a_pass(self):
        def edit(*_):
            (self.root/"scripts/probe.py").write_text("changed")
            return 0
        self.assertEqual(self.run_gates(edit,limit=0)[0],2)
        self.assertEqual(runner.load(self.path,self.stamp)["steps"]["foundation"]["state"],"interrupted")

    def test_generated_and_secret_files_do_not_enter_fingerprint(self):
        (self.root/"scripts/.env.local").write_text("fixture")
        (self.root/"scripts/output.pem").write_text("fixture")
        (self.root/"scripts/dist").mkdir()
        (self.root/"scripts/dist/example.js").write_text("fixture")
        self.assertEqual(runner.source_stamp(self.root),self.stamp)

if __name__=="__main__":
    unittest.main()
