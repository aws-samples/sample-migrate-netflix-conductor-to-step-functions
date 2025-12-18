#!/bin/bash

# Start Conductor locally for development
# This script starts Conductor, Elasticsearch, and the UI using Docker Compose

echo "🚀 Starting Conductor locally for Media-Conductor-Workflow-Service development"
echo ""

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker is not running. Please start Docker and try again."
    exit 1
fi

# Start Conductor services
echo "📦 Starting Conductor services..."
docker-compose -f ../docker/docker-compose-conductor.yml up -d

echo ""
echo "⏳ Waiting for services to be healthy..."
echo "This may take 2-3 minutes for first startup..."

# Wait for services to be healthy
timeout=300  # 5 minutes
elapsed=0
interval=10

while [ $elapsed -lt $timeout ]; do
    if docker-compose -f ../docker/docker-compose-conductor.yml ps | grep -q "healthy"; then
        if curl -s http://localhost:8080/health > /dev/null 2>&1; then
            echo ""
            echo "✅ Conductor services are running!"
            echo ""
            echo "🌐 Access URLs:"
            echo "  • Conductor Server: http://localhost:8080"
            echo "  • Conductor UI: http://localhost:5000"
            echo "  • Elasticsearch: http://localhost:9200"
            echo ""
            echo "📋 Next steps:"
            echo "  1. Register workflows: ./scripts/register-workflow.sh"
            echo "  2. Deploy AWS infrastructure: npm run deploy"
            echo "  3. Test the workflow: ./scripts/e2e-test.sh"
            echo ""
            exit 0
        fi
    fi
    
    sleep $interval
    elapsed=$((elapsed + interval))
    echo "⏳ Still waiting... ($elapsed/${timeout}s)"
done

echo ""
echo "❌ Timeout waiting for Conductor to start. Check logs:"
echo "docker-compose -f ../docker/docker-compose-conductor.yml logs"
exit 1