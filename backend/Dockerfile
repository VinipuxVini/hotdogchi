FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci
COPY . .
RUN npm run db:generate && npm run build --workspace @hotdogchi/backend

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/frontend/package.json ./frontend/package.json
COPY --from=build /app/backend/prisma ./backend/prisma
RUN npm ci --omit=dev
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/scripts ./backend/scripts
RUN npm run db:generate
EXPOSE 3000
CMD ["sh", "-c", "npm run prisma:migrate --workspace @hotdogchi/backend && npm run prisma:seed --workspace @hotdogchi/backend && npm run start:prod --workspace @hotdogchi/backend"]
