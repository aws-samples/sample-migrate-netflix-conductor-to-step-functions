FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./
RUN npm ci --only=production

# Copy source code
COPY dist/ ./dist/
COPY src/ ./src/

# Expose port
EXPOSE 3000

# Start the HTTP server
CMD ["node", "dist/ecs-tasks/mediaconvert/server.js"]