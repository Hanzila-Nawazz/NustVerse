# Content scoring

`LocalProvider(directory)` runs CPU ONNX inference. Score all overlapping BERT token windows from title, description and extracted text using the maximum toxicity label probability. Score JPEG, PNG frames and every rendered PDF page using the Falconsai ViT NSFW class probability. Preserve the maximum per modality.

`AzureProvider(endpoint, key)` uses HTTPS Content Safety 2023-10-01 with overlapping text windows and JPEG-encoded images. Normalize the maximum text severity and image Sexual severity with the four-level scale. Fail on non-success or incomplete outputs.

`screen(job, provider, read_file, seconds=110) -> Scores` leaves a score absent when the modality has no input. Accept only checked bytes of the matching format; bound file size and raster dimensions. Rendering, timeout or scoring errors fail the attempt. External links are never fetched. Test input sources, multiple pages and frames, malformed input, both providers and real offline inference.
