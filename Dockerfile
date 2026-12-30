FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NEXT_PUBLIC_API_BASE_URL=http://localhost:8000

# Install Node.js 22 for the Next.js frontend
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates gnupg \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list \
    && apt-get update && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install backend dependencies
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt
COPY backend/main.py /app/backend/main.py
RUN mkdir -p /app/backend/fastf1_cache

# Install and build frontend
COPY frontend/package.json frontend/package-lock.json* /app/frontend/
RUN npm --prefix /app/frontend ci || npm --prefix /app/frontend install
COPY frontend /app/frontend
RUN npm --prefix /app/frontend run build

EXPOSE 8000 3000

CMD ["sh", "-c", "uvicorn main:app --app-dir /app/backend --host 0.0.0.0 --port 8000 & npm --prefix /app/frontend run start"]
