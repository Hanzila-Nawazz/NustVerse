# Content check image

Build from this service directory. Use a pinned Python slim image, wheel-only dependencies and verified model artifacts. Run as UID/GID 10001. The default production target contains local ONNX weights and no test tools. The test target includes lint and a 60% coverage gate. No runtime model downloads.
