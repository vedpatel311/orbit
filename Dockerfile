FROM node:24-slim AS interface
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --no-progress
COPY frontend ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /orbit/backend
COPY backend/pyproject.toml ./
COPY backend/app ./app
COPY backend/migrations ./migrations
RUN pip install --no-cache-dir -e .
COPY --from=interface /src/frontend/dist /orbit/frontend/dist
RUN useradd --create-home orbit && mkdir /data && chown orbit /data
USER orbit
# The container's own network needs 0.0.0.0. compose.yaml publishes it to localhost only.
ENV ORBIT_HOST=0.0.0.0 ORBIT_DATA_DIR=/data
VOLUME /data
EXPOSE 8765
HEALTHCHECK --interval=10s --start-period=20s CMD ["python", "-m", "app.cli", "health"]
CMD ["python", "-m", "app.cli", "serve"]
