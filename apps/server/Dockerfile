# 热量PK 服务端镜像（Fastify 5 + Node 22 内置 node:sqlite + Sharp + AI 适配层）
# 构建上下文必须是仓库根目录（需要根 lockfile / workspace 配置）：
#   docker build -f apps/server/Dockerfile -t reliang-pk-server:0.0.1 .
# 或直接：docker compose up -d --build
# 说明：本机开发环境未安装 Docker，本 Dockerfile 未经实际 docker build 验证（见 README/DELIVERY）。
# 要求：镜像内 Node 需内置可用的 node:sqlite（Node 22.13+ 已默认启用；下面有启动前自检）。

# ---------- 构建阶段：安装依赖 + 编译 TypeScript + 产出独立运行目录 ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
# 自检：当前镜像的 Node 必须支持内置 node:sqlite（服务端数据层依赖它，不依赖原生 better-sqlite3）
RUN node -e "require('node:sqlite'); console.log('node:sqlite ok on', process.version)"

# 先只复制 manifest 与 lockfile，充分利用 Docker 层缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/

# frozen-lockfile 需要 workspace 内全部 importer 的 package.json（上面已复制）
RUN pnpm install --frozen-lockfile --filter @reliang-pk/server...

COPY apps/server ./apps/server
RUN pnpm --filter @reliang-pk/server build

# 产出独立运行目录：dist + migrations + config/prompts + 生产依赖（不含 devDependencies / workspace 其他包）
RUN pnpm --filter @reliang-pk/server deploy --prod /prod/server

# ---------- 运行阶段 ----------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
# better-sqlite3 / @node-rs/argon2 可能在启动时打印实验性警告，保持日志干净
ENV NODE_OPTIONS=--disable-warning=ExperimentalWarning

RUN groupadd --system --gid 10001 appuser \
 && useradd --system --uid 10001 --gid appuser --create-home appuser

COPY --from=build /prod/server ./
# 提示词源码：与默认 PROMPT_DIR=./config/prompts 对应（deploy 目录已含 config，这里显式覆盖保证一致）
COPY --from=build /app/apps/server/config/prompts ./config/prompts

ENV PROMPT_DIR=./config/prompts
ENV DATABASE_PATH=/app/data/app.db \
    UPLOAD_DIR=/app/data/uploads \
    TEMP_DIR=/app/data/tmp

# 数据目录（SQLite + 上传图片 + 临时文件）通过卷持久化；原图不在服务器
RUN mkdir -p /app/data/uploads /app/data/tmp \
 && chown -R appuser:appuser /app/data
VOLUME ["/app/data"]

USER appuser
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
