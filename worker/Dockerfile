FROM python:3.12-slim

# libmagic for content sniffing. No compilers: every dependency ships wheels.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libmagic1 \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 10001 worker
WORKDIR /app
COPY pyproject.toml ./
COPY slod_worker ./slod_worker
ARG INSTALL_DEV=false
RUN pip install --no-cache-dir . \
 && if [ "$INSTALL_DEV" = "true" ]; then pip install --no-cache-dir ".[dev]"; fi
COPY tests ./tests

USER worker
ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "slod_worker"]
