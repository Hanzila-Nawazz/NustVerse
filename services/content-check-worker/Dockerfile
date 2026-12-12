FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS dependencies
ENV PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /build
COPY requirements.txt fetch_models.py ./
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --only-binary=:all: -r requirements.txt
RUN python fetch_models.py /opt/models

FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS runtime
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ORT_DISABLE_TELEMETRY=1
WORKDIR /app
COPY --from=dependencies /opt/venv /opt/venv
COPY --from=dependencies /opt/models /opt/models
COPY APACHE-2.0 MODEL-NOTICES /opt/models/
COPY worker.py screening.py abuse.py ./
USER 10001:10001
CMD ["python", "worker.py"]

FROM runtime AS test
USER root
RUN pip install --no-cache-dir --only-binary=:all: coverage==7.18.0 ruff==0.17.6
COPY test_worker.py ./
ENV COVERAGE_FILE=/tmp/.coverage OPENBLAS_NUM_THREADS=1
USER 10001:10001
CMD ["sh", "-c", "ruff check --no-cache --select E4,E7,E9,F . && coverage run --branch --source=screening,worker -m unittest -v && coverage report --fail-under=60"]

FROM runtime AS production
