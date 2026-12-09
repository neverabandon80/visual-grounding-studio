# Product app: built frontend, /health, /api/v1 and /mcp.
# The only host-published port. No GPU and no model packages. Build context: repository root.

FROM node:24.16.0-slim AS frontend
RUN npm install -g pnpm@12.10.1
WORKDIR /src/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build

FROM astral/uv:0.12.23-trixie-slim
ENV UV_PYTHON_INSTALL_DIR=/opt/python \
    UV_PYTHON_PREFERENCE=only-managed \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock backend/.python-version ./
RUN uv python install 3.13 && uv sync --frozen --no-dev
COPY backend/app/ ./app/
COPY --from=frontend /src/frontend/dist/ ./static/
ENV PATH=/opt/venv/bin:${PATH} \
    PYTHONUNBUFFERED=1 \
    STATIC_DIR=/app/static
# Same uid as the grounder and the owner of /data/visualgrounding (1000:1000).
RUN useradd --uid 1000 --create-home visualgrounding
USER 1000:1000
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
