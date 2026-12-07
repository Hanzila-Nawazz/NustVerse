"""Consume durable content check requests and recover due jobs from PostgreSQL."""
import asyncio
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
from pathlib import Path
import signal
from threading import Lock, Thread
from urllib.error import URLError
from urllib.request import urlopen
from uuid import UUID

from minio import Minio
import nats
from nats.errors import TimeoutError as NatsTimeout
from nats.js.api import AckPolicy, ConsumerConfig
import psycopg
import urllib3

from screening import AzureProvider, LocalProvider, MAX_FILE_BYTES, screen

TOPIC = "resource.content_check_requested"
DURABLE = "content-check-worker"
LOG = logging.getLogger(DURABLE)
OUTCOMES = ("completed", "retry", "stale", "invalid", "dependency_error")


@dataclass(frozen=True)
class Config:
    database: str
    nats_url: str
    stream: str
    prefix: str
    endpoint: str
    access_key: str
    secret_key: str
    bucket: str
    region: str
    storage_tls: bool
    db_tls: bool

    @classmethod
    def load(cls):
        env = os.environ
        return cls(
            env["DATABASE_URL"], env["NATS_URL"], env.get("NATS_STREAM_NAME", "NUSTVERSE_EVENTS"),
            env.get("NATS_SUBJECT_PREFIX", "nustverse"), env["STORAGE_ENDPOINT"],
            env["STORAGE_ACCESS_KEY"], env["STORAGE_SECRET_KEY"], env["STORAGE_CLEAN_BUCKET"],
            env.get("STORAGE_REGION", "us-east-1"), env.get("STORAGE_USE_SSL", "false") == "true",
            env.get("DB_REQUIRE_TLS", "true") == "true",
        )


class Repository:
    def __init__(self, config: Config):
        self.config = config

    def query(self, sql: str, params: tuple = ()):
        options = {"sslmode": "verify-full"} if self.config.db_tls else {}
        with psycopg.connect(self.config.database, connect_timeout=5, **options) as connection:
            return connection.execute(sql, params).fetchone()[0]

    def claim(self, job: UUID | None = None, revision: UUID | None = None):
        return self.query("SELECT app_private.claim_content_check(%s,%s)", (job, revision))

    def complete(self, job: dict, provider: str, scores) -> bool:
        return self.query(
            "SELECT app_private.complete_content_check(%s,%s,%s,%s,%s)",
            (job["id"], job["attempt"], provider, scores.text, scores.image),
        )

    def retry(self, job: dict) -> bool:
        return self.query("SELECT app_private.retry_content_check(%s,%s)", (job["id"], job["attempt"]))


class Storage:
    def __init__(self, config: Config):
        self.bucket = config.bucket
        self.client = Minio(
            config.endpoint, access_key=config.access_key, secret_key=config.secret_key,
            secure=config.storage_tls, region=config.region,
            http_client=urllib3.PoolManager(timeout=urllib3.Timeout(connect=5, read=10), retries=False),
        )

    def __call__(self, file: dict) -> bytes:
        size = file["bytes"]
        if file["bucket"] != self.bucket or not 0 < size <= MAX_FILE_BYTES:
            raise ValueError("Invalid checked object")
        response = self.client.get_object(self.bucket, file["key"])
        try:
            data = response.read(size + 1)
            if len(data) != size:
                raise ValueError("Checked object size mismatch")
            return data
        finally:
            response.close()
            response.release_conn()


class Telemetry:
    def __init__(self):
        self.lock = Lock()
        self.ready = False
        self.counts = Counter({outcome: 0 for outcome in OUTCOMES})

    def update(self, ready: bool, outcome: str | None = None):
        with self.lock:
            self.ready = ready
            if outcome:
                self.counts[outcome] += 1

    def snapshot(self):
        with self.lock:
            return self.ready, self.counts.copy()


def probes(telemetry: Telemetry):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            ready, counts = telemetry.snapshot()
            status = 200
            content_type = "text/plain; charset=utf-8"
            if self.path == "/metrics":
                header = "# TYPE content_check_jobs_total counter\n"
                counters = "".join(
                    f'content_check_jobs_total{{outcome="{key}"}} {count}\n' for key, count in counts.items()
                )
                body = header + counters + f"# TYPE content_check_ready gauge\ncontent_check_ready {int(ready)}\n"
                content_type = "text/plain; version=0.0.4; charset=utf-8"
            elif self.path == "/healthz" or (self.path == "/readyz" and ready):
                body = "ok\n"
            elif self.path == "/readyz":
                status, body = 503, "unavailable\n"
            else:
                status, body = 404, "not found\n"
            data = body.encode()
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    return Handler


def event_ids(message, subject: str) -> tuple[UUID, UUID]:
    event = json.loads(message.data)
    if message.subject != subject or event["topic"] != TOPIC:
        raise ValueError("Unexpected event topic")
    ids = UUID(event["entity_id"]), UUID(event["payload"]["revision_id"]), UUID(event["event_id"])
    if not all(identifier.int for identifier in ids) or datetime.fromisoformat(event["created_at"]).tzinfo is None:
        raise ValueError("Invalid event envelope")
    return ids[0], ids[1]


def process(repo, provider, storage, job_id=None, revision=None) -> str | None:
    job = repo.claim(job_id, revision)
    if job is None:
        return None
    try:
        scores = screen(job, provider, storage)
    except Exception as error:
        # Diagnostics must never contain upload contents, endpoint keys or storage credentials.
        LOG.warning("Content check attempt failed (%s)", type(error).__name__)
        return "retry" if repo.retry(job) else "stale"
    return "completed" if repo.complete(job, provider.name, scores) else "stale"


async def receive(message, subject, run_job) -> str | None:
    try:
        job, revision = event_ids(message, subject)
    except (ValueError, TypeError, KeyError, AttributeError):
        await message.term()
        return "invalid"
    try:
        outcome = await run_job(job, revision)
    except Exception:
        await message.nak(delay=5)
        raise
    await message.ack()
    return outcome


async def consume(config, repo, provider, storage, telemetry, stop):
    connection = None
    while not stop.is_set():
        try:
            connection = await nats.connect(
                config.nats_url, connect_timeout=3, max_reconnect_attempts=1,
            )
            subject = f"{config.prefix}.{TOPIC}"
            js = connection.jetstream(timeout=5)
            consumer = ConsumerConfig(
                durable_name=DURABLE, filter_subject=subject, ack_policy=AckPolicy.EXPLICIT,
                ack_wait=180, max_deliver=5, max_ack_pending=4,
            )
            subscription = await js.pull_subscribe(subject, DURABLE, config.stream, config=consumer)
            async def run_job(*args):
                return await asyncio.to_thread(process, repo, provider, storage, *args)

            while not stop.is_set():
                try:
                    messages = await subscription.fetch(1, timeout=3)
                except NatsTimeout:
                    messages = []
                for message in messages:
                    telemetry.update(True, await receive(message, subject, run_job))
                if not stop.is_set():
                    # Recover interrupted claims, scheduled retries, expired events and relay outages.
                    telemetry.update(True, await run_job())
        except Exception as error:
            telemetry.update(False, "dependency_error")
            LOG.warning("Content check dependency unavailable (%s)", type(error).__name__)
            try:
                await asyncio.wait_for(stop.wait(), timeout=3)
            except TimeoutError:
                # PostgreSQL is authoritative even while the broker is unavailable.
                if not stop.is_set():
                    try:
                        outcome = await asyncio.to_thread(process, repo, provider, storage)
                        telemetry.update(False, outcome)
                    except Exception:
                        pass
        finally:
            if connection is not None:
                await connection.close()
                connection = None


def main():
    import sys
    if sys.argv[1:] == ["--healthcheck"]:
        try:
            with urlopen("http://127.0.0.1:8080/readyz", timeout=2):
                return 0
        except (URLError, TimeoutError):
            return 1

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    telemetry = Telemetry()
    try:
        config = Config.load()
        provider_name = os.environ.get("CONTENT_CHECK_PROVIDER", "local")
        if provider_name == "local":
            provider = LocalProvider(Path("/opt/models"))
        elif provider_name == "azure":
            provider = AzureProvider(os.environ["AZURE_CONTENT_SAFETY_ENDPOINT"], os.environ["AZURE_CONTENT_SAFETY_KEY"])
        else:
            raise ValueError("Unknown content check provider")
        repo, storage = Repository(config), Storage(config)

        async def run():
            stop = asyncio.Event()
            loop = asyncio.get_running_loop()
            for signum in (signal.SIGTERM, signal.SIGINT):
                loop.add_signal_handler(signum, stop.set)
            await consume(config, repo, provider, storage, telemetry, stop)

        with ThreadingHTTPServer(("0.0.0.0", 8080), probes(telemetry)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                asyncio.run(run())
            finally:
                server.shutdown()
        return 0
    except Exception as error:
        LOG.error("Content check startup failed (%s)", type(error).__name__)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
