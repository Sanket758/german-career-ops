import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from check_cv import check_text, load_rules  # noqa: E402

CV_TEXT = """Example Candidate
example@example.test
PROFILE SUMMARY
A software engineer develops dependable services and collaborates with product and design teams. The work includes planning, implementation, testing, maintenance, documentation, and thoughtful communication across technical and business groups. Clear ownership, practical problem solving, and careful delivery support useful products for customers and colleagues in changing environments.
CORE COMPETENCIES
Data pipelines
PROFESSIONAL EXPERIENCE
• Built data pipelines with Airflow and dbt, improving reliable delivery through tested transformations and clear operational documentation for cross-functional teams.
PROJECTS
TECHNICAL SKILLS
Airflow, dbt
EDUCATION
LANGUAGES
German, English
"""


class RuleConfigurationTests(unittest.TestCase):
    def test_generic_defaults_accept_neutral_cv_content(self):
        rules = load_rules(override_path=Path("/nonexistent/cv_rules.local.yaml"))
        result = check_text(CV_TEXT, "default", rules=rules)

        self.assertEqual(rules["ats"]["name"], "")
        self.assertEqual(rules["ats"]["contact_tokens"], [])
        self.assertEqual(rules["profiles"]["default"]["required"], [])
        self.assertEqual(rules["german"]["relocation_phrase"], "")
        self.assertEqual(result.failures, [])

    def test_user_override_enforces_configured_candidate_rules(self):
        override = """
ats:
  name: Example Candidate
  contact_tokens: [example@example.test]
profiles:
  data_engineering:
    required: [pipelines]
competencies:
  pipelines:
    label: Data pipeline delivery
    keywords: [Airflow, dbt]
    min_keywords: 2
"""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cv_rules.local.yaml"
            path.write_text(override, encoding="utf-8")
            rules = load_rules(override_path=path)

        result = check_text(CV_TEXT, "data_engineering", rules=rules)

        self.assertEqual(result.failures, [])
        self.assertEqual(rules["profiles"]["data_engineering"]["required"], ["pipelines"])
        self.assertEqual(rules["competencies"]["pipelines"]["min_keywords"], 2)


if __name__ == "__main__":
    unittest.main()
