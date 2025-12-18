FROM node:18-alpine

WORKDIR /app

# Copy package files from root
COPY ../../../package*.json ./
RUN npm ci --only=production

# Copy built server file
COPY server.js ./

# Expose port
EXPOSE 3000

# Start the HTTP server
CMD ["node", "server.js"]