# Content check worker CI

Build the test stage, run lint and offline model/unit tests without network, and require 60% Python coverage. Trigger on worker, infrastructure or SQL changes and manual runs. Keep contents permission read-only and prune dangling images after the build.
