# backend/Dockerfile
# Этап 1: Установка зависимостей
# Node 20 is end-of-life (2026-04-30) and no longer receives security patches.
# Node 22 is a supported Maintenance LTS line. bookworm matches the OS the
# previous node:20 images used, so apt packages (python, postgres client) stay put.
FROM node:22-bookworm AS deps
ENV npm_config_fetch_retries=5 \
	npm_config_fetch_retry_mintimeout=20000 \
	npm_config_fetch_retry_maxtimeout=120000 \
	npm_config_fetch_timeout=600000 \
	npm_config_prefer_offline=true \
	npm_config_progress=false \
	npm_config_audit=false \
	npm_config_fund=false
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma/
RUN --mount=type=cache,target=/root/.npm \
	--mount=type=cache,target=/root/.cache \
	set -eux; \
	npm pkg delete scripts.postinstall; \
	heartbeat() { while true; do echo "[docker] backend npm ci is still running..."; sleep 20; done; }; \
	for attempt in 1 2 3; do \
		heartbeat & heartbeat_pid=$!; \
		if npm ci --prefer-offline; then \
			status=0; \
		else \
			status=$?; \
		fi; \
		kill "$heartbeat_pid" || true; \
		wait "$heartbeat_pid" 2>/dev/null || true; \
		if [ "$status" -eq 0 ]; then \
			exit 0; \
		fi; \
		echo "npm ci failed on attempt ${attempt}; retrying after backoff..."; \
		rm -rf node_modules; \
		if [ "$attempt" -eq 3 ]; then \
			exit "$status"; \
		fi; \
		sleep $((attempt * 15)); \
	done

# Этап 2: Сборка приложения
FROM node:22-bookworm AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build
# Ensure python helper scripts are available alongside compiled dist
RUN mkdir -p dist/scripts && cp src/scripts/*.py dist/scripts/ 2>/dev/null || true

# Этап 3: Запуск в продакшене
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
# Копируем только то, что нужно для запуска
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
# Keep network-heavy apt/pip after builder artifacts are copied so this stage
# does not compete with `npm ci` in the deps stage.
# upgrade applies Debian security patches on top of the base image snapshot.
# Python stays Debian bookworm's 3.11 (amd64). Do not ask pip to resolve from
# the PyPI simple index: pip 23.0.1 reports "from versions: none" when that
# large index times out, which is what failed the Coolify build. Download the
# pinned cp311 manylinux wheels directly, then install them offline.
RUN set -eux; \
	apt-get update; \
	DEBIAN_FRONTEND=noninteractive apt-get upgrade -y; \
	apt-get install -y --no-install-recommends \
		ca-certificates \
		curl \
		openssl \
		postgresql-client \
		python3 \
		python3-pip; \
	python3 -c 'import platform, sys; print("python", sys.version); print("machine", platform.machine())'; \
	mkdir -p /tmp/wheels; \
	download() { \
		url="$1"; \
		name="$(basename "$url")"; \
		echo "[docker] downloading ${name}"; \
		curl --fail --location --show-error \
			--retry 5 --retry-all-errors --retry-delay 5 \
			--connect-timeout 20 --max-time 300 \
			--output "/tmp/wheels/${name}" \
			"$url"; \
	}; \
	download https://files.pythonhosted.org/packages/02/03/74fe2a4cb3817d94d86402f2506554130a2f01414e299b5a843e5a8a957f/numpy-2.4.6-cp311-cp311-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl; \
	download https://files.pythonhosted.org/packages/01/45/8b3492e2e725091ec33e6a09628d102c9aabffafbe84f316327dc71b98d6/ortools-9.14.6206-cp311-cp311-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl; \
	download https://files.pythonhosted.org/packages/b3/7d/01e62f59e4166af1be6238d9f2b7f3453630c51b8044b412d05b5606532a/absl_py-2.5.1-py3-none-any.whl; \
	download https://files.pythonhosted.org/packages/3a/a9/0770e9316611d45b9eb7bc5d1266a327b21d3c237fb288aa679ce419296e/pandas-3.1.1-cp311-cp311-manylinux_2_24_x86_64.manylinux_2_28_x86_64.whl; \
	download https://files.pythonhosted.org/packages/fa/b1/b59d405d64d31999244643d88c45c8241c58f17cc887e73bcb90602327f8/protobuf-6.31.1-cp39-abi3-manylinux2014_x86_64.whl; \
	download https://files.pythonhosted.org/packages/49/d3/b8441a820a491ddfc024b0b0cf0393375b75ea13866d9c66727e54c2fc80/typing_extensions-4.16.0-py3-none-any.whl; \
	download https://files.pythonhosted.org/packages/a3/ce/f9018bf69ae91b273b6391a095e7c93fa5e1617f25b6ba81ad4b20c9df10/immutabledict-4.3.1-py3-none-any.whl; \
	download https://files.pythonhosted.org/packages/2f/a9/52b89563d154433d79b51ed1eb4842bf7334cb2696891a7fe135618853d7/python_dateutil-4.0.0-py3-none-any.whl; \
	download https://files.pythonhosted.org/packages/0a/66/9a06c2227fedfd4919f0eaaa8b94377d9730882a7e4f95823c9a331ab5e1/tzdata-2026.6-py2.py3-none-any.whl; \
	python3 -m pip install --no-cache-dir --break-system-packages --no-index --no-deps /tmp/wheels/*.whl; \
	python3 -c 'import numpy; from ortools.sat.python import cp_model; print("numpy", numpy.__version__, "ortools", cp_model.__name__)'; \
	rm -rf /tmp/wheels /var/lib/apt/lists/*
# The previous image copied the full install, including Vite's esbuild 0.21.5.
# That binary is compiled with Go 1.20.12, which is the stdlib Coolify reports
# (CVE-2023-45288, CVE-2024-24790, CVE-2025-68121, and the rest of that set).
# tsx pulls a second esbuild (0.25.x) that is also short of the current Go patches.
# The API process is plain Node and does not execute esbuild. Keep production
# dependencies only (prisma stays, it runs `migrate deploy`). OpenSSL is
# installed above so generate selects the bookworm openssl-3.0.x engine
# instead of the slim image's openssl-1.1.x fallback. Refuse to ship esbuild.
RUN npm prune --omit=dev \
	&& npx prisma generate \
	&& leftovers="$(find node_modules -type f -name esbuild -print)" \
	&& if [ -n "$leftovers" ]; then \
		echo "Go esbuild binaries must not ship in the runtime image:"; \
		printf '%s\n' "$leftovers"; \
		exit 1; \
	fi

EXPOSE 4000
# curl is used by the Coolify healthcheck (GET http://localhost:4000/api/health)
# Run database migrations deploy (safe, non-destructive), then start server
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]