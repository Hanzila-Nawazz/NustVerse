# Build-time model packages

`fetch(directory: Path) -> None` downloads the pinned quantized Detoxify BERT, its tokenizer and the Falconsai ViT NSFW export. Validate SHA-256 for each artifact and fail the image build on missing or different bytes. The production worker reads the packaged artifacts offline.
