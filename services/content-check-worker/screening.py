"""Score checked upload content without changing persisted state."""
from collections.abc import Callable, Iterator
from contextlib import closing
from dataclasses import dataclass
from io import BytesIO
import base64
import http.client
import json
import math
from pathlib import Path
import time
from typing import Protocol
from urllib.parse import urlsplit

import numpy as np
from PIL import Image, ImageOps
import pypdfium2 as pdfium

from abuse import is_abusive

MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_IMAGE_PIXELS = 16_000_000
MAX_IMAGE_EDGE = 1024
IMAGE_FORMATS = {"jpg": "JPEG", "png": "PNG"}


class Provider(Protocol):
    name: str

    def text_scores(self, text: str) -> Iterator[float]: ...
    def image_score(self, image: Image.Image) -> float: ...


@dataclass
class Scores:
    text: float | None = None
    image: float | None = None


class LocalProvider:
    name = "local"

    def __init__(self, directory: Path):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        ort.disable_telemetry_events()
        options = ort.SessionOptions()
        options.log_severity_level = 3
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        self.text = ort.InferenceSession(str(directory / "text.onnx"), options, providers=["CPUExecutionProvider"])
        self.image = ort.InferenceSession(str(directory / "image.onnx"), options, providers=["CPUExecutionProvider"])
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256, stride=32)
        self.text_inputs = [item.name for item in self.text.get_inputs()]
        self.image_input = self.image.get_inputs()[0].name

    def text_scores(self, text: str) -> Iterator[float]:
        encoding = self.tokenizer.encode(text)
        for window in (encoding, *encoding.overflowing):
            fields = {"input_ids": window.ids, "attention_mask": window.attention_mask,
                      "token_type_ids": window.type_ids}
            inputs = {key: np.asarray([fields[key]], dtype=np.int64) for key in self.text_inputs}
            logits = np.asarray(self.text.run(None, inputs)[0], dtype=np.float64)
            if logits.shape != (1, 6) or not np.isfinite(logits).all():
                raise ValueError("Unexpected toxicity model output")
            yield float(np.max(1 / (1 + np.exp(-np.clip(logits, -100, 100)))))

    def image_score(self, image: Image.Image) -> float:
        with image.resize((224, 224), Image.Resampling.BILINEAR) as resized:
            pixels = np.asarray(resized, dtype=np.float32) / 127.5 - 1
        values = pixels.transpose(2, 0, 1)[None, ...]
        logits = np.asarray(self.image.run(None, {self.image_input: values})[0], dtype=np.float64)
        if logits.shape != (1, 2) or not np.isfinite(logits).all():
            raise ValueError("Unexpected NSFW model output")
        probabilities = np.exp(logits[0] - np.max(logits))
        return float(probabilities[1] / probabilities.sum())


class AzureProvider:
    name = "azure"
    categories = {"Hate", "SelfHarm", "Sexual", "Violence"}

    def __init__(self, endpoint: str, key: str):
        url = urlsplit(endpoint)
        if (url.scheme != "https" or not url.hostname or url.username or url.password
                or url.path not in ("", "/") or url.query or url.fragment or not key):
            raise ValueError("Set an HTTPS Azure Content Safety endpoint and key")
        self.host, self.port, self.key = url.hostname, url.port or 443, key

    def analyze(self, kind: str, content: dict) -> dict[str, int]:
        connection = http.client.HTTPSConnection(self.host, self.port, timeout=10)
        try:
            connection.request(
                "POST", f"/contentsafety/{kind}:analyze?api-version=2023-10-01",
                json.dumps({**content, "categories": sorted(self.categories), "outputType": "FourSeverityLevels"}),
                {"Ocp-Apim-Subscription-Key": self.key, "Content-Type": "application/json"},
            )
            response = connection.getresponse()
            if response.status != 200:
                raise RuntimeError("Azure Content Safety request failed")
            analysis = json.loads(response.read(65536))["categoriesAnalysis"]
            severities = {item["category"]: item["severity"] for item in analysis}
            if (len(analysis) != len(self.categories) or severities.keys() != self.categories
                    or any(type(value) is not int or value not in (0, 2, 4, 6) for value in severities.values())):
                raise ValueError("Unexpected Azure Content Safety categories")
            return severities
        finally:
            connection.close()

    def text_scores(self, text: str) -> Iterator[float]:
        for start in range(0, len(text), 1900):
            end = start + 2000
            yield max(self.analyze("text", {"text": text[start:end]}).values()) / 6
            if end >= len(text):
                break

    def image_score(self, image: Image.Image) -> float:
        with BytesIO() as buffer:
            image.save(buffer, format="JPEG", quality=85)
            encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
        return self.analyze("image", {"image": {"content": encoded}})["Sexual"] / 6


def as_rgb(image: Image.Image) -> Image.Image:
    if "A" not in image.getbands() and "transparency" not in image.info:
        return image.convert("RGB")
    with image.convert("RGBA") as rgba, rgba.getchannel("A") as alpha:
        background = Image.new("RGB", image.size, "white")
        background.paste(rgba, mask=alpha)
        return background


def uploaded_images(data: bytes, expected_format: str) -> Iterator[Image.Image]:
    with Image.open(BytesIO(data), formats=[expected_format]) as image:
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("Image exceeds content check limits")
        for index in range(getattr(image, "n_frames", 1)):
            image.seek(index)
            with image.copy() as frame:
                frame.thumbnail((MAX_IMAGE_EDGE, MAX_IMAGE_EDGE), Image.Resampling.LANCZOS)
                with ImageOps.exif_transpose(frame) as oriented:
                    yield as_rgb(oriented)


def pdf_images(data: bytes) -> Iterator[Image.Image]:
    with closing(pdfium.PdfDocument(data)) as document:
        if len(document) == 0:
            raise ValueError("PDF has no pages")
        for index in range(len(document)):
            with closing(document[index]) as page:
                edge = max(page.get_size())
                if not math.isfinite(edge) or edge <= 0:
                    raise ValueError("Invalid PDF page size")
                scale = min(2, (MAX_IMAGE_EDGE - 1) / edge)
                with closing(page.render(scale=scale)) as bitmap, bitmap.to_pil() as image:
                    yield image.convert("RGB")


def checked_score(score: float) -> float:
    if not 0 <= score <= 1:
        raise ValueError("Invalid content score")
    return score


def screen(job: dict, provider: Provider, read_file: Callable[[dict], bytes], seconds: float = 110) -> Scores:
    end = time.monotonic() + seconds
    scores = Scores()

    def check_time() -> None:
        if time.monotonic() >= end:
            raise TimeoutError("Content check exceeded time limit")

    for source in (job["title"], job["description"], *(file["text"] for file in job["files"])):
        if source and source.strip():
            check_time()
            if is_abusive(source):
                scores.text = 1.0
                continue
            for score in provider.text_scores(source):
                check_time()
                scores.text = max(scores.text or 0, checked_score(score))
    for file in job["files"]:
        kind = file["format"]
        if kind not in {"pdf", *IMAGE_FORMATS}:
            continue
        check_time()
        data = read_file(file)
        images = pdf_images(data) if kind == "pdf" else uploaded_images(data, IMAGE_FORMATS[kind])
        with closing(images):
            for image in images:
                with image:
                    check_time()
                    scores.image = max(scores.image or 0, checked_score(provider.image_score(image)))
                    check_time()
    return scores
