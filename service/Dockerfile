# 建置（在 repo 根目錄執行）：docker build -f service/Dockerfile -t tbdrug-service .
# 執行：docker run --rm -p 8787:8787 --read-only --cap-drop ALL tbdrug-service
# 映像檔只含引擎與服務層，沒有相依套件，執行時不需要連網。
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY js/engine ./js/engine
COPY service ./service
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "service/server.mjs"]
