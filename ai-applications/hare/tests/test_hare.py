from pathlib import Path

from aiapp_core.flowtest import run_flow
from aiapp_core.pdfgen import write_pdf
from hare.policies import POLICIES, find_policy
from hare.spec import SPEC, answer_from_policy, context, dummy_read, summarize


def test_answers_from_the_customers_policy_and_cites_the_clause():
    a = dummy_read(["Question from Mette Larsen <mette.larsen@kunde.test>: Am I covered? My washing machine leaked"])
    assert a.covered == "yes" and a.policy_number == "H-204518"
    assert "§4.2 Water damage" in a.clauses
    assert "§4.2" in a.reply and "DKK 2,500" in a.reply and a.reply.startswith("Dear Mette Larsen")
    assert summarize(a).startswith("Mette Larsen: covered (§4.2 Water damage, §4.5 Groundwater and rising damp).")


def test_not_covered_and_partly_covered():
    ida = find_policy("ida.krogh@kunde.test")
    assert answer_from_policy("Ida Krogh", "I dropped my laptop", ida).covered == "no"
    bike = answer_from_policy("Ida Krogh", "My bike was stolen", ida)
    assert bike.covered == "partly" and bike.issues  # conditions: the employee checks them


def test_no_cover_in_the_policy_is_not_covered():
    a = dummy_read(["Question from Jonas Berg <jonas.berg@kunde.test>: Cancelled trip - is it covered?"])
    assert a.covered == "no" and a.policy_number == "H-311907" and "does not include cover" in a.reply
    assert a.issues  # the employee checks for another policy


def test_unknown_customer_needs_a_person():
    a = dummy_read(["Question from Karl Ukendt <karl@kunde.test>: Am I covered for storm damage?"])
    assert a.covered == "unclear" and a.policy_number is None
    assert summarize(a).endswith("Check the draft reply before sending.")


def test_claude_gets_the_policy_with_the_mail(tmp_path: Path):
    pdf = write_pdf(tmp_path / "q.pdf", "From: Jonas Berg\n\nI dropped my laptop. Am I covered?",
                    title="Question from Jonas Berg <jonas.berg@kunde.test>: Dropped laptop")
    text = context([pdf])
    assert "Policy H-311907" in text and "§5.1 Accidental damage" in text
    stranger = write_pdf(tmp_path / "s.pdf", "x", title="Question from Karl <karl@kunde.test>: x")
    assert context([stranger]).startswith("No policy was found")


def test_full_flow_with_an_edited_reply(tmp_path: Path):
    sent = run_flow(SPEC, tmp_path, ["question_mette_larsen.pdf"],
                    ["Question from Sofie Nielsen <sofie.nielsen@kunde.test>: Storm damage to my roof"])
    assert sent["ready"]["result"].startswith("Sofie Nielsen: covered (§2.3 Storm damage")
    assert sent["post"]["description"].startswith("Answer the customer's coverage question")
    assert len(POLICIES) == 5


def test_the_employee_edits_the_reply_before_sending(tmp_path: Path):
    import json

    from fastapi.testclient import TestClient

    from aiapp_core import create_app
    from aiapp_core.testing import FakeHorizon, deliver_by_mail, mail_source, make_settings

    settings = make_settings(tmp_path)
    app = create_app(SPEC, settings, sender=FakeHorizon(), start_worker=False)
    deliver_by_mail(settings.inbox_dir, [("question_jonas.pdf", "Question from Jonas Berg <jonas.berg@kunde.test>: Dropped my laptop")],
                    mail_source(subject="Dropped my laptop"))
    app.state.worker.run_once(wait=True)
    job = app.state.db.list_jobs()[0]
    with TestClient(app) as client:
        client.post("/login", data={"email": "anna@horizon.demo", "password": "demo"})
        page = client.get(f"/results/{job.external_id}").text
        assert "Reply to the customer (edit before sending)" in page and "Send the reply" in page
        client.post(f"/results/{job.external_id}/store", data={"edited": "Dear Jonas,\n\nYes, covered (§5.1).\n\nAnna"})
    stored = app.state.db.stored_results(job.external_id)[0]
    assert json.loads(stored["data"])["reply"] == "Dear Jonas,\n\nYes, covered (§5.1).\n\nAnna"
    assert stored["target"] == "customer_reply"
