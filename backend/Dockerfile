# Nayak backend (FastAPI) image
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/app/src \
    FASTEMBED_CACHE_PATH=/opt/fastembed \
    HF_HUB_DISABLE_TELEMETRY=1

WORKDIR /app

# Dependencies (requirements.txt minus the "-e ." self-install line; the
# package is put on the path through PYTHONPATH instead).
# beautifulsoup4 is declared in pyproject.toml and used by app/vector_db/ingest.py but is
# missing from requirements.txt; versions pinned exactly as in uv.lock.
COPY requirements.txt ./
RUN grep -v '^-e ' requirements.txt > /tmp/requirements.txt \
 && pip install -r /tmp/requirements.txt \
 && rm /tmp/requirements.txt \
 && pip install beautifulsoup4==4.15.0 soupsieve==2.9.2

# Bake the embedding model into the image so the container never has to
# download it at runtime
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2')"

COPY alembic.ini ./
COPY alembic ./alembic
COPY src ./src
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY docker-secrets.py /usr/local/bin/docker-secrets.py

# /app/data holds the SQLite database (bind-mounted from the host in docker-compose.yml)
RUN useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin nayak \
 && mkdir -p /app/data \
 && chmod 0755 /usr/local/bin/docker-entrypoint.sh /usr/local/bin/docker-secrets.py \
 && chown -R nayak:nayak /app /opt/fastembed

USER nayak

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/openapi.json', timeout=4).status == 200 else 1)"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["uvicorn", "app.api_server:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
