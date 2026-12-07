FROM python:3.13.3-alpine AS dependencies
COPY kong/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --only-binary=:all: --target /deps -r /tmp/requirements.txt

FROM python:3.13.3-alpine
ENV PYTHONPATH=/deps
WORKDIR /renderer
COPY --from=dependencies /deps /deps
COPY kong/kong.yml kong/render.py ./
COPY kong/plugins/ ./plugins/
USER 1001:1001
ENTRYPOINT ["python", "/renderer/render.py"]
