"""Fetch only pinned model packages during image construction."""
import hashlib
from pathlib import Path
import shutil
import sys
from urllib.request import urlopen

TEXT = "Xenova/toxic-bert/resolve/65cbc2607cb7fad64f98d1e8a5a3d1f8577895fd"
IMAGE = "onnx-community/nsfw_image_detection-ONNX/resolve/1ceb3c7fe1e9f3f2507e6df577437f23a9149fd5"
FILES = {
    "text.onnx": (
        f"{TEXT}/onnx/model_quantized.onnx",
        "620012c9bed13e3c58b9c959d160d955ff033a1a27528212b9da5b0aa4ac3f73",
    ),
    "tokenizer.json": (f"{TEXT}/tokenizer.json", "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66"),
    "image.onnx": (
        f"{IMAGE}/onnx/model_q4.onnx",
        "6c68b125d5d8f557329a8c8fc88cc38c06a12c27ee45aaa03a554d07a89180d3",
    ),
}


def fetch(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for target, (package, expected) in FILES.items():
        path = directory / target
        with urlopen(f"https://huggingface.co/{package}", timeout=120) as response, path.open("wb") as file:
            shutil.copyfileobj(response, file)
        with path.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != expected:
                raise ValueError(f"Invalid registry checksum for {target}")


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
