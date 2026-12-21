from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase,main,mock
import importlib.util
import json

spec=importlib.util.spec_from_file_location("velnox_agent_runner",Path(__file__).with_name("velnox-agent-runner.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)

class RunnerTest(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.state=Path(tmp.name)/"agent"
        patch=mock.patch.object(r,"STATE",self.state)
        patch.start();self.addCleanup(patch.stop)

    def test_explicit_credentials_are_not_inherited(self):
        with mock.patch.dict(r.os.environ,{"OPENAI_API_KEY":"dummy","GITHUB_TOKEN":"dummy","DATABASE_URL":"dummy","PATH":"/usr/bin"},clear=True):
            self.assertEqual(r.child_env(),{"PATH":"/usr/bin"})

    def test_enqueued_file_never_supplies_instructions(self):
        r.enqueue()
        (self.state/"pending").write_text("untrusted content not used")
        with mock.patch.object(r,"checkout",side_effect=r.Blocked("clean branch required")),mock.patch.object(r,"auth") as auth:
            self.assertEqual(r.work(),2)
            auth.assert_not_called()
        self.assertFalse((self.state/"pending").exists())
        self.assertEqual(json.loads((self.state/"last.json").read_text())["state"],"blocked")

    def test_verified_exit_requires_local_qa_and_no_publish(self):
        r.enqueue()
        with mock.patch.object(r,"checkout"),mock.patch.object(r,"auth",return_value={}),mock.patch.object(r,"run") as run:
            run.return_value.returncode=0
            self.assertEqual(r.work(),0)
            issued=[c.args[0] for c in run.call_args_list]
        self.assertIn("workspace-write",issued[0])
        self.assertEqual(issued[1],["python3","scripts/continue-velnox.py","--through","buyer-edge"])
        self.assertEqual(json.loads((self.state/"last.json").read_text())["state"],"review_required")

    def test_agent_failure_does_not_run_qa_or_retry(self):
        r.enqueue()
        with mock.patch.object(r,"checkout"),mock.patch.object(r,"auth",return_value={}),mock.patch.object(r,"run") as run:
            run.return_value.returncode=7
            self.assertEqual(r.work(),1)
            run.assert_called_once()
        self.assertFalse((self.state/"pending").exists())
        self.assertEqual(json.loads((self.state/"last.json").read_text()),{"state":"failed","exit":7})

if __name__=="__main__":
    main()
