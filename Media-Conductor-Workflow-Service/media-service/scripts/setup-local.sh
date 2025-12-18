#!/bin/bash

# Setup script for local development environment

echo "🚀 Setting up Media Conductor Workflow Service locally..."

# Start Docker Compose services
echo "📦 Starting Docker services..."
docker compose up -d

# Wait for services to be ready
echo "⏳ Waiting for services to start..."
sleep 30

# Setup LocalStack resources
echo "🔧 Setting up LocalStack resources..."
export AWS_DEFAULT_REGION=us-east-1
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test

# Create S3 buckets
aws --endpoint-url=http://localhost:4566 --region=us-east-1 s3 mb s3://media-conductor-input-local
aws --endpoint-url=http://localhost:4566 --region=us-east-1 s3 mb s3://media-conductor-output-local

# Create DynamoDB table
aws --endpoint-url=http://localhost:4566 --region=us-east-1 dynamodb create-table \
    --table-name media-conductor-workflows-local \
    --attribute-definitions AttributeName=workflowId,AttributeType=S AttributeName=status,AttributeType=S AttributeName=createdAt,AttributeType=S \
    --key-schema AttributeName=workflowId,KeyType=HASH \
    --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5

# Create SQS queue
aws --endpoint-url=http://localhost:4566 --region=us-east-1 sqs create-queue --queue-name media-conductor-ingest-local

# Register Conductor workflow
echo "🎭 Registering Conductor workflow..."
curl -X POST http://localhost:8080/api/metadata/workflow \
  -H "Content-Type: application/json" \
  -d @src/workflows/media-processing-workflow.json

echo "✅ Local environment setup complete!"
echo ""
echo "🌐 Access URLs:"
echo "  - Conductor UI: http://localhost:5000"
echo "  - Conductor API: http://localhost:8080"
echo "  - DynamoDB Admin: http://localhost:8001"
echo "  - LocalStack: http://localhost:4566"
echo ""
echo "🧪 To run tests against local environment:"
echo "  export AWS_ENDPOINT_URL=http://localhost:4566"
echo "  export CONDUCTOR_BASE_URL=http://localhost:8080"
echo "  npm test"