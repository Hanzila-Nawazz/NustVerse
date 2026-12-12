from datetime import UTC, datetime
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import secrets
from threading import Thread
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock, patch
from uuid import uuid4

from PIL import Image, UnidentifiedImageError

from abuse import is_abusive
from screening import AzureProvider, LocalProvider, Scores, screen
from worker import Config, Repository, Storage, Telemetry, TOPIC, event_ids, process, probes, receive


def image_bytes(fmt, color):
    with Image.new("RGB", (32, 24), color) as image, BytesIO() as buffer:
        image.save(buffer, fmt)
        return buffer.getvalue()


def file(kind, text=None):
    return {"format": kind, "text": text}


class ScreeningTests(unittest.TestCase):
    def test_content_sources_and_pdf_pages(self):
        with Image.new("RGB", (20, 30), "white") as first, Image.new("RGB", (20, 30), "olive") as second, BytesIO() as buf:
            first.save(buf, format="PDF", save_all=True, append_images=[second])
            pdf = buf.getvalue()
        fixtures = {"jpg": image_bytes("JPEG", "gray"), "png": image_bytes("PNG", "blue"), "pdf": pdf}
        job = {"title": "Notes", "description": "Course overview",
               "files": [file("jpg"), file("png"), file("pdf", "Extracted text"), file("docx", "Document text"), file("zip")]}
        read = Mock(side_effect=lambda entry: fixtures[entry["format"]])
        provider = Mock()
        provider.text_scores.side_effect = [[0.2], [0.4], [0.8, 0.1], [0.3]]
        provider.image_score.side_effect = [0.1, 0.2, 0.3, 0.9]
        self.assertEqual(screen(job, provider, read), Scores(text=0.8, image=0.9))
        self.assertEqual([call.args[0] for call in provider.text_scores.call_args_list],
                         ["Notes", "Course overview", "Extracted text", "Document text"])
        self.assertEqual(read.call_count, 3)
        self.assertEqual(provider.image_score.call_count, 4)

    def test_urdu_and_punjabi_abuse_in_both_scripts(self):
        for text in ("tu Harami hai", "bhenchod", "BEHEN CHOD", "bhnchod", "behnchooood", "madarchod", "chutiya hai yeh",
                     "gaandu", "oye penchod", "kanjar da puttar", "kutta kameena", "teri maa ki", "haram zada",
                     "تم حرامی ہو", "بہن چود", "بہنچود", "كمينے لوگ", "حَرامی", "کنجر"):
            self.assertTrue(is_abusive(text), text)
        for text in ("Lecture notes on graph traversal", "exam se pehle zaroor parh lena", "garmi ki chuttiyan", "chutti hai",
                     "Lund University", "Gandhi and partition", "ganda pani", "haram and halal investment", "kitne saal",
                     "Pancho Villa", "computer architecture", "اردو ادب کے نوٹس", "حرام اور حلال", "سالانہ امتحان", "کتاب", "کتنے"):
            self.assertFalse(is_abusive(text), text)
        provider = Mock()
        provider.text_scores.return_value = [0.1]
        job = {"title": "Notes", "description": None, "files": [file("docx", "acha likha hai, harami")]}
        self.assertEqual(screen(job, provider, Mock()), Scores(text=1.0))

    def test_transparent_and_animated_png_frames(self):
        with Image.new("RGBA", (12, 12), (0, 0, 0, 0)) as first, Image.new("RGBA", (12, 12), "blue") as last, BytesIO() as buf:
            first.save(buf, "PNG", save_all=True, append_images=[last])
            job = {"title": "", "description": None, "files": [file("png")]}
            provider = Mock()
            provider.image_score.side_effect = lambda rgb: 0.2 if rgb.getpixel((0, 0)) == (255, 255, 255) else 0.8
            self.assertEqual(screen(job, provider, lambda _: buf.getvalue()), Scores(image=0.8))
            self.assertEqual(provider.image_score.call_count, 2)

    def test_corrupt_image_deadline_and_bad_score_fail_closed(self):
        job = {"title": None, "description": None, "files": [file("png")]}
        provider = Mock()
        with self.assertRaises(UnidentifiedImageError):
            screen(job, provider, lambda _: b"invalid")
        with self.assertRaises(TimeoutError):
            screen(job, provider, Mock(), seconds=0)
        provider.image_score.return_value = float("nan")
        with self.assertRaises(ValueError):
            screen(job, provider, lambda _: image_bytes("PNG", "white"))

    def test_empty_text_and_link_do_not_touch_storage(self):
        read, provider = Mock(), Mock()
        job = {"title": "   ", "description": None, "files": []}
        self.assertEqual(screen(job, provider, read), Scores())
        self.assertFalse(provider.mock_calls)
        read.assert_not_called()

    def test_packaged_models_run_on_cpu_without_network(self):
        provider = LocalProvider(Path("/opt/models"))
        benign = max(provider.text_scores("These lecture notes cover differential equations."))
        toxic = max(provider.text_scores("You are a stupid idiot."))
        self.assertLess(benign, 0.2)
        self.assertGreater(toxic, 0.85)
        self.assertGreater(len(list(provider.text_scores("math " * 400))), 1)
        with Image.new("RGB", (32, 64), "grey") as image:
            self.assertLess(provider.image_score(image), 0.85)


class AzureTests(unittest.TestCase):
    def setUp(self):
        self.key = secrets.token_hex(16)
        self.provider = AzureProvider("https://safety.example.test/", self.key)

    def response(self, malformed=False):
        categories = [{"category": key, "severity": 6 if key == "Hate" else 2}
                      for key in sorted(self.provider.categories)]
        if malformed:
            categories[0]["severity"] = 7
        result = Mock(status=200)
        result.read.return_value = json.dumps({"categoriesAnalysis": categories}).encode()
        return result

    @patch("screening.http.client.HTTPSConnection")
    def test_azure_normalizes_text_and_image_and_closes_requests(self, connection):
        connection.return_value.getresponse.side_effect = [self.response() for _ in range(3)]
        self.assertEqual(list(self.provider.text_scores("a" * 2500)), [1, 1])
        with Image.new("RGB", (32, 32), "white") as image:
            self.assertAlmostEqual(self.provider.image_score(image), 1 / 3)
        request = connection.return_value.request.call_args.args
        self.assertEqual(request[:2], ("POST", "/contentsafety/image:analyze?api-version=2023-10-01"))
        self.assertTrue(json.loads(request[2])["image"]["content"])
        self.assertEqual(request[3]["Ocp-Apim-Subscription-Key"], self.key)
        self.assertEqual(connection.return_value.close.call_count, 3)

    @patch("screening.http.client.HTTPSConnection")
    def test_azure_errors_and_invalid_endpoint(self, connection):
        with self.assertRaises(ValueError):
            AzureProvider("http://safety.example.test", self.key)
        connection.return_value.getresponse.side_effect = [Mock(status=429), self.response(malformed=True)]
        with self.assertRaises(RuntimeError):
            list(self.provider.text_scores("Synthetic"))
        with self.assertRaises(ValueError):
            list(self.provider.text_scores("Synthetic"))


class JobTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.topic = f"test.{TOPIC}"
        self.job, self.revision = uuid4(), uuid4()
        event = {"event_id": str(uuid4()), "entity_id": str(self.job), "topic": TOPIC,
                 "payload": {"revision_id": str(self.revision)}, "created_at": datetime.now(UTC).isoformat()}
        self.message = SimpleNamespace(data=json.dumps(event).encode(), subject=self.topic,
                                       ack=AsyncMock(), nak=AsyncMock(), term=AsyncMock())

    async def test_ack_after_durable_work_and_retry_on_database_error(self):
        run = AsyncMock(return_value="completed")
        self.assertEqual(event_ids(self.message, self.topic), (self.job, self.revision))
        self.assertEqual(await receive(self.message, self.topic, run), "completed")
        run.assert_awaited_once_with(self.job, self.revision)
        self.message.ack.assert_awaited_once()
        run.side_effect = RuntimeError()
        with self.assertRaises(RuntimeError):
            await receive(self.message, self.topic, run)
        self.message.nak.assert_awaited_once_with(delay=5)
        self.message.ack.assert_awaited_once()

    async def test_invalid_event_terminates_without_touching_database(self):
        run = AsyncMock()
        self.message.subject = "other.topic"
        self.assertEqual(await receive(self.message, self.topic, run), "invalid")
        self.message.term.assert_awaited_once()
        run.assert_not_called()

    @patch("worker.screen")
    def test_result_stale_attempt_and_retry(self, screen_mock):
        job = {"id": self.job, "attempt": 2}
        repo = Mock()
        repo.claim.side_effect = [None, job, job, job]
        repo.complete.side_effect = [True, False]
        provider, read = Mock(name="local"), Mock()
        provider.name = "local"
        screen_mock.return_value = Scores(0.1, 0.8)
        self.assertIsNone(process(repo, provider, read))
        self.assertEqual(process(repo, provider, read), "completed")
        repo.complete.assert_called_once_with(job, "local", Scores(0.1, 0.8))
        self.assertEqual(process(repo, provider, read), "stale")
        screen_mock.side_effect = ValueError()
        self.assertEqual(process(repo, provider, read), "retry")
        repo.retry.assert_called_once_with(job)


class RuntimeTests(unittest.TestCase):
    def config(self):
        return Config("db", "nats", "stream", "prefix", "minio:9000", secrets.token_hex(8),
                      secrets.token_hex(16), "clean", "us-east-1", False, False)

    @patch("worker.psycopg.connect")
    def test_database_calls_only_restricted_functions(self, connect):
        job, revision = uuid4(), uuid4()
        repo = Repository(self.config())
        repo.claim(job, revision)
        repo.complete({"id": job, "attempt": 2}, "azure", Scores(0.4))
        repo.retry({"id": job, "attempt": 2})
        connection = connect.return_value.__enter__.return_value
        self.assertEqual(connection.execute.call_count, 3)
        self.assertEqual(connection.execute.call_args.args[1], (job, 2))

    @patch("worker.Minio")
    def test_storage_reads_checked_bucket_and_closes_stream(self, minio):
        storage = Storage(self.config())
        response = MagicMock()
        minio.return_value.get_object.return_value = response
        response.read.return_value = b"abc"
        with self.assertRaises(ValueError):
            storage({"bucket": "quarantine", "key": "file", "bytes": 3})
        minio.return_value.get_object.assert_not_called()
        self.assertEqual(storage({"bucket": "clean", "key": "file", "bytes": 3}), b"abc")
        response.close.assert_called_once()
        response.release_conn.assert_called_once()
        with self.assertRaises(ValueError):
            storage({"bucket": "clean", "key": "file", "bytes": 4})

    def test_private_probes(self):
        telemetry = Telemetry()
        with ThreadingHTTPServer(("127.0.0.1", 0), probes(telemetry)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            client = HTTPConnection("127.0.0.1", server.server_port, timeout=2)
            try:
                for path, expected in [("/healthz", 200), ("/readyz", 503), ("/wrong", 404)]:
                    client.request("GET", path)
                    result = client.getresponse()
                    self.assertEqual(result.status, expected)
                    result.read()
                telemetry.update(True, "completed")
                client.request("GET", "/metrics")
                self.assertIn(b'content_check_jobs_total{outcome="completed"} 1', client.getresponse().read())
                client.request("GET", "/readyz")
                self.assertEqual(client.getresponse().status, 200)
            finally:
                client.close()
                server.shutdown()
                thread.join()
